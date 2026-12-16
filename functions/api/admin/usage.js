import { verifySession, getCookie, isLiveAdmin } from "../../_lib/session.js"

async function cloudflare(env, date, now) {
  const token = env.CF_USAGE_TOKEN || env.CF_ANALYTICS_TOKEN
  if (!token || !env.CF_ACCOUNT_ID) return { missing: true }
  // Keep datasets independent so one unavailable metric doesn't hide the others.
  async function query(field) {
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      headers: { Authorization: "Bearer " + token.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query Usage($account: string!) {
          viewer { accounts(filter: {accountTag: $account}) { rows: ${field} } }
        }`,
        variables: { account: env.CF_ACCOUNT_ID.trim() },
      }),
    })
    if (!response.ok) return null
    const result = await response.json()
    const rows = result.data?.viewer?.accounts?.[0]?.rows
    return !result.errors?.length && Array.isArray(rows) ? rows : null
  }
  const [workers, operations, storage] = await Promise.all([
    query(`workersInvocationsAdaptive(limit: 1, filter: {
      datetime_geq: "${date}T00:00:00Z", datetime_leq: "${now}"
    }) { sum { requests } }`),
    query(`kvOperationsAdaptiveGroups(limit: 100, filter: { date_geq: "${date}", date_leq: "${date}" }) {
      dimensions { actionType } sum { requests }
    }`),
    query(`kvStorageAdaptiveGroups(limit: 1000, filter: { date_geq: "${date}", date_leq: "${date}" }) {
      dimensions { namespaceId } max { byteCount }
    }`),
  ].map((task) => task.catch(() => null)))
  const totals = {}
  if (workers) totals.requests = workers.length ? workers[0].sum.requests : 0
  if (operations) {
    for (const key of ["read", "write", "delete", "list"]) {
      totals[key] = operations.filter((row) => row.dimensions.actionType === key)
        .reduce((n, row) => n + row.sum.requests, 0)
    }
  }
  if (storage?.length) totals.bytes = storage.reduce((n, row) => n + row.max.byteCount, 0)
  return totals
}

async function apify(env) {
  if (!env.APIFY_TOKEN) return null
  const response = await fetch("https://api.apify.com/v2/users/me/limits", {
    headers: { Authorization: "Bearer " + env.APIFY_TOKEN.trim() },
    redirect: "error",
    signal: AbortSignal.timeout(9000),
  })
  if (!response.ok) return null
  const { data } = await response.json()
  const used = data.current.monthlyUsageUsd
  const limit = data.limits.maxMonthlyUsageUsd
  const { startAt, endAt } = data.monthlyUsageCycle
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(limit) || limit <= 0 ||
      !(Date.parse(startAt) <= Date.now() && Date.now() <= Date.parse(endAt))) return null
  return { used, limit, endAt }
}

export async function onRequestGet({ request, env }) {
  const headers = { "Cache-Control": "private, no-store" }
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!user || !(await isLiveAdmin(user, env))) return new Response(null, { status: 403, headers })
  const now = new Date().toISOString()
  const [cf, credits] = await Promise.all([
    cloudflare(env, now.slice(0, 10), now.split(".")[0] + "Z").catch(() => ({})),
    apify(env).catch(() => null),
  ])
  return Response.json({ now, cf, credits }, { headers })
}
