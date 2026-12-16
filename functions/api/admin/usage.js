import { records } from "../../_lib/records.js"
import { verifySession, getCookie, isLiveAdmin } from "../../_lib/session.js"

async function readApi(url, options) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 9000)
  try {
    const response = await fetch(url, { ...options, redirect: "manual", signal: controller.signal })
    if (!response.ok) return { failure: "HTTP " + response.status }
    return await response.json()
  } catch {
    return { failure: controller.signal.aborted ? "Request timed out" : "Connection or response error" }
  } finally {
    clearTimeout(timer)
  }
}

async function cloudflare(env, date, now) {
  const token = env.CF_USAGE_TOKEN || env.CF_ANALYTICS_TOKEN
  if (!token || !env.CF_ACCOUNT_ID) return { missing: true }
  // Keep datasets independent so one unavailable metric doesn't hide the others.
  const issues = new Set()
  async function query(field) {
    const result = await readApi("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { Authorization: "Bearer " + token.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query Usage($account: string!) {
          viewer { accounts(filter: {accountTag: $account}) { rows: ${field} } }
        }`,
        variables: { account: env.CF_ACCOUNT_ID.trim() },
      }),
    })
    const rows = result.data?.viewer?.accounts?.[0]?.rows
    if (!result.errors?.length && Array.isArray(rows)) return rows
    const message = result.errors?.[0]?.message || ""
    issues.add(result.failure || (/auth|permit|permission|access|forbidden/i.test(message)
      ? "Access denied. Check Account Analytics Read permission."
      : message ? "Analytics query rejected" : "No matching account data"))
    return null
  }
  const [workers, pages, operations, storage, d1] = await Promise.all([
    query(`workersInvocationsAdaptive(limit: 1, filter: {
      datetime_geq: "${date}T00:00:00Z", datetime_leq: "${now}"
    }) { sum { requests } }`),
    query(`pagesFunctionsInvocationsAdaptiveGroups(limit: 1, filter: {
      date_geq: "${date}", date_leq: "${date}"
    }) { sum { requests } }`),
    query(`kvOperationsAdaptiveGroups(limit: 100, filter: { date_geq: "${date}", date_leq: "${date}" }) {
      dimensions { actionType } sum { requests }
    }`),
    query(`kvStorageAdaptiveGroups(limit: 1000, filter: { date_geq: "${date}", date_leq: "${date}" }) {
      dimensions { namespaceId } max { byteCount }
    }`),
    ...(env.SCENEAGB_DB ? [query(`d1AnalyticsAdaptiveGroups(limit: 1, filter: { date_geq: "${date}", date_leq: "${date}" }) {
      sum { rowsRead rowsWritten }
    }`)] : []),
  ].map((task) => task.catch(() => null)))
  const totals = { issues: [...issues] }
  if (d1?.length) {
    totals.d1Reads = d1[0].sum.rowsRead
    totals.d1Writes = d1[0].sum.rowsWritten
  }
  if (workers && pages) {
    totals.workers = workers.reduce((sum, row) => sum + row.sum.requests, 0)
    totals.pages = pages.reduce((sum, row) => sum + row.sum.requests, 0)
    if (totals.pages + totals.workers > 0) totals.requests = totals.pages + totals.workers
    else totals.issues.push("Waiting for request analytics.")
  }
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
  if (!env.APIFY_TOKEN) return { failure: "APIFY_TOKEN is missing" }
  const headers = { Authorization: "Bearer " + env.APIFY_TOKEN.trim() }
  const { data, failure } = await readApi("https://api.apify.com/v2/users/me/limits", { headers })
  if (failure) return { failure }
  let used = data.current?.monthlyUsageUsd
  const limit = data.limits?.maxMonthlyUsageUsd
  let cycle = data.monthlyUsageCycle || data.usageCycle
  if (!cycle?.endAt || !Number.isFinite(used)) {
    const monthly = await readApi("https://api.apify.com/v2/users/me/usage/monthly", { headers })
    if (monthly.failure) return { failure: monthly.failure }
    cycle = monthly.data.usageCycle
    used = monthly.data.totalUsageCreditsUsd
  }
  const { startAt, endAt } = cycle || {}
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(limit) || limit <= 0 ||
      !(Date.parse(startAt) <= Date.now() && Date.now() <= Date.parse(endAt))) return null
  return { used, limit, endAt }
}

export async function onRequestGet({ request, env }) {
  const headers = { "Cache-Control": "private, no-store" }
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!user || !(await isLiveAdmin(user, env))) return new Response(null, { status: 403, headers })
  const params = new URL(request.url).searchParams
  if (params.has("storage")) {
    const kv = env.SCENEAGB_KV
    const cursor = params.get("storage")
    const page = await kv.list({ limit: 36, ...(cursor && { cursor }) })
    let bytes = 0
    // Bound concurrent binary reads and return only aggregate sizes to the admin.
    for (let i = 0; i < page.keys.length; i += 4) {
      const sizes = await Promise.all(page.keys.slice(i, i + 4).map(async ({ name }) => {
        const value = await kv.get(name, "arrayBuffer")
        return value?.byteLength || 0
      }))
      bytes += sizes.reduce((a, b) => a + b, 0)
    }
    return Response.json({ bytes, next: page.list_complete ? null : page.cursor }, { headers })
  }
  const now = new Date().toISOString()
  const [cf, credits] = await Promise.all([
    cloudflare(env, now.slice(0, 10), now.split(".")[0] + "Z").catch(() => ({})),
    apify(env).catch(() => null),
  ])
  if (env.SCENEAGB_DB) {
    cf.d1Bound = true
    const info = await env.SCENEAGB_DB.prepare("SELECT 1").all().catch(() => null)
    cf.d1Bytes = info?.meta?.size_after
  }
  let balance = credits
  if (!credits?.endAt && env.SCENEAGB_KV) {
    const last = await records(env).get("tracker:state", "json").catch(() => null)
    if (Number.isFinite(last?.used) && last.used >= 0 && last.balanceChecked && Date.parse(last.balanceEnd) > Date.now())
      balance = { used: last.used, limit: 5, snapshot: last.balanceChecked }
  }
  return Response.json({ now, cf, credits: balance }, { headers })
}
