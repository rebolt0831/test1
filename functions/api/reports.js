import { records } from "../_lib/records.js"
import { verifySession, getCookie, isLiveAdmin } from "../_lib/session.js"
const reply = (value, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } })
const prefix = "broken:v1:"
export async function onRequest({ request, env }) {
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!user) return reply({}, 401)
  const kv = records(env)
  if (!kv) return reply({}, 503)
  if (request.method === "GET") {
    if (!(await isLiveAdmin(user, env))) return reply({}, 403)
    const reports = []
    let cursor
    do {
      const page = await kv.list({ prefix, cursor })
      for (const key of page.keys) if (key.metadata) reports.push(key.metadata)
      cursor = page.list_complete ? null : page.cursor
    } while (cursor)
    return reply(reports.sort((a, b) => b.date - a.date))
  }
  if (request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin)
    return reply({}, 403)
  const body = await request.json().catch(() => null)
  if (
    !body ||
    typeof body.id !== "string" ||
    !body.id ||
    body.id.length > 300 ||
    typeof body.exclusive !== "boolean"
  )
    return reply({}, 400)
  const { id, exclusive } = body
  const key = prefix + (exclusive ? "exclusive:" : "main:") + id
  if (body.resolve) {
    if (!(await isLiveAdmin(user, env))) return reply({}, 403)
    await kv.delete(key)
    return reply({ ok: true })
  }
  if (!user.hasAccess || (exclusive && !user.hasExclusive)) return reply({}, 403)
  const packs = await kv.get(exclusive ? "exclusive-packs" : "packs", "json")
  if (!packs?.some((p) => String(p.id || p.img) === id)) return reply({}, 404)
  if (!(await kv.get(key))) await kv.put(key, "open", { metadata: { id, exclusive, date: Date.now() } })
  return reply({ ok: true })
}
