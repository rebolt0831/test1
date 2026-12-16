import { records } from "../_lib/records.js"
import { verifySession, getCookie, isLiveAdmin } from "../_lib/session.js"
import { publishedIds, removeCover } from "../_lib/covers.js"
import { boardItems, remember, invalidate, publicCover } from "../_lib/edge.js"

const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
const fail = (error, status = 400) => reply({ error }, status)
async function list(kv, prefix) {
  const keys = []
  let cursor
  do {
    const page = await kv.list({ prefix, cursor })
    keys.push(...page.keys)
    cursor = page.list_complete ? null : page.cursor
  } while (cursor)
  return keys
}
export async function onRequest({ request, env }) {
  const kv = records(env)
  if (!kv) return fail("Board unavailable", 503)
  const requestId = new URL(request.url).searchParams.get("request")
  if (request.method === "GET" && requestId !== null) {
    if (!/^daily-[0-9a-f]{64}$/.test(requestId)) return fail("Invalid request")
    const item = await kv.get("request:" + requestId, "json")
    if (item?.type !== "request") return fail("Request unavailable", 404)
    return reply({ description: item.description || "" })
  }
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  const key = "community:v1"
  const items = (await (request.method === "GET" ? boardItems(request, kv) : kv.get(key, "json"))) || []
  const removedIds = []
  if (request.method === "GET") {
    if (new URL(request.url).searchParams.has("showcase"))
      return reply(items.filter((item) => item.type === "edit"))
    const submitted = await remember(request, "requests", 60, async () => (await list(kv, "request:"))
      .map((key) => key.metadata)
      .filter((item) => item?.type))
    submitted.sort((a, b) => b.created - a.created)
    items.unshift(...submitted)
    // Build the index once. Only send totals and the current user's own flag.
    const votes = items.some((i) => i.type === "request") ? await remember(request, "votes", 30, async () => {
      const index = Object.create(null)
      for (const { name } of await list(kv, "vote:")) {
        const [, id, voter] = name.split(":")
        ;(index[id] ??= []).push(voter)
      }
      return index
    }) : {}
    return reply(
      items.map((item) => {
        if (item.type !== "request") return item
        const voters = votes[item.id] || []
        return {
          ...item,
          votes: voters.length,
          mine: voters.includes(user?.id),
        }
      }),
    )
  }
  if (request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin)
    return fail("Invalid request", 403)
  if (!user) return fail("Log in to continue", 401)
  const body = await request.json()
  const submittedKey =
    /^daily-[0-9a-f]{64}$/.test(body.id) && ["vote", "remove", "promote", "update"].includes(body.action)
      ? "request:" + body.id
      : null
  const item = submittedKey ? await kv.get(submittedKey, "json") : items.find((i) => i.id === body.id)
  if (submittedKey && !item?.type) return fail("Entry unavailable")
  if (body.action === "vote") {
    if (!user.hasAccess || !user.id) return fail("Verified members only", 403)
    if (item?.type !== "request") return fail("Voting closed")
    const name = "vote:" + item.id + ":" + user.id
    if (body.on) await kv.put(name, "1")
    else await kv.delete(name)
    await invalidate(request, "votes")
    return reply({ ok: true })
  }
  if (!(await isLiveAdmin(user, env))) return fail("Team only", 403)
  if (body.action === "remove" && submittedKey) {
    // Keep the daily slot occupied after moderation.
    await kv.put(submittedKey, "{}", { expirationTtl: 48 * 3600 })
    await invalidate(request, "requests")
    return reply({ ok: true })
  }
  const previous = publishedIds(items)
  if (body.action === "remove" && item) items.splice(items.indexOf(item), 1)
  else if (body.action === "promote" && item?.type === "request") item.type = "soon"
  else if (body.action === "add" || body.action === "update") {
    const editing = body.action === "update"
    if (editing && (!item || item.type !== body.type)) return fail("Entry changed. Reload to try again.")
    const clean = (k) =>
      String(body[k] || "")
        .trim()
        .slice(0, 120)
    const entry = {
      id: editing ? item.id : crypto.randomUUID(),
      type: clean("type"),
    }
    if (!["soon", "request", "edit"].includes(entry.type)) return fail("Choose a type")
    if (entry.type === "edit") {
      entry.credit = clean("credit")
      entry.url = String(body.url || "").slice(0, 1000)
      if (!entry.credit || !/^https:\/\//i.test(entry.url))
        return fail("Editor credit and HTTPS link required")
      if (!editing) {
        // The public grid holds four rows of six, independent of the admin's device.
        const overflow = items.filter((other) => other.type === "edit").slice(23)
        for (const old of overflow) {
          removedIds.push(old.id)
          items.splice(items.indexOf(old), 1)
        }
      }
    } else {
      entry.title = clean("title")
      if (!entry.title) return fail("Title required")
    }
    if (!editing && items.length >= 100) return fail("Remove an older entry first")
    if (editing) Object.assign(item, entry)
    else items.unshift(entry)
  } else return fail("Entry unavailable")
  if (submittedKey) {
    const { description, ...summary } = item
    await kv.put(submittedKey, JSON.stringify(item), { metadata: summary })
    await invalidate(request, "requests")
  } else {
    await kv.put(key, JSON.stringify(items))
    await invalidate(request, "board")
    const current = publishedIds(items)
    for (const id of previous) {
      if (current.has(id)) continue
      await publicCover(request, id).then(({ cache, key }) => cache.delete(key)).catch(() => {})
      await removeCover(kv, id).catch(() => console.warn("Cover cleanup pending", id))
    }
  }
  return reply({
    ok: true,
    removedIds,
    entry:
      body.action === "add"
        ? { ...items[0], mine: false, votes: 0 }
        : body.action === "update"
          ? item
          : null,
  })
}
