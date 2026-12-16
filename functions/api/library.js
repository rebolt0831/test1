import { records } from "../_lib/records.js"
import { verifySession, getCookie } from "../_lib/session.js"

const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } })
// Read both original records until the first unified save. Old records remain intact.
async function originalLibrary(kv, id) {
  const read = async (scope) => (await kv.get("library:v1:" + id + ":" + scope, "json"))?.data || {}
  const [main, exclusive] = await Promise.all([read("main"), read("exclusive")])
  const collections = new Map()
  const data = { fav: [], history: [], following: [] }
  for (const [source, prefix] of [
    [main, "m:"],
    [exclusive, "x:"],
  ]) {
    const scoped = (items) => (items || []).map((item) => prefix + item)
    for (const field of Object.keys(data)) data[field].push(...scoped(source[field]))
    for (const { name, ids } of source.collections || []) {
      if (!collections.has(name)) collections.set(name, [])
      collections.get(name).push(...scoped(ids))
    }
  }
  data.collections = Array.from(collections, ([name, ids]) => ({ name, ids }))
  return { rev: 0, data }
}
export async function onRequest({ request, env }) {
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!user?.id) return reply({}, 401)
  const kv = records(env)
  if (!kv) return reply({}, 503)
  const url = new URL(request.url)
  const unified = url.searchParams.has("unified")
  const key = unified
    ? "library:v2:" + user.id
    : "library:v1:" + user.id + (url.searchParams.has("exclusive") ? ":exclusive" : ":main")
  const current =
    (await kv.get(key, "json")) || (unified ? await originalLibrary(kv, user.id) : { rev: 0, data: {} })
  if (request.method === "GET") return reply({ ...current, owner: user.id })
  if (request.method !== "POST" || request.headers.get("Origin") !== url.origin) return reply({}, 403)
  const body = await request.json().catch(() => null)
  if (!body || body.owner !== user.id) return reply({}, 403)
  if (body.rev !== current.rev) return reply(current, 409)
  const ids = (a) =>
    Array.isArray(a) &&
    a.length <= (unified ? 2000 : 1000) &&
    a.every(
      (x) => typeof x === "string" && (unified ? /^[mx]:/.test(x) && x.length <= 322 : x.length <= 320),
    )
  const d = body.data
  if (
    !d ||
    !ids(d.fav) ||
    !ids(d.history) ||
    !ids(d.following) ||
    !Array.isArray(d.collections) ||
    d.collections.length > (unified ? 400 : 200) ||
    !d.collections.every((c) => typeof c?.name === "string" && c.name.length <= 150 && ids(c.ids))
  )
    return reply({}, 400)
  const data = {
    fav: d.fav,
    history: d.history,
    following: d.following,
    collections: d.collections.map(({ name, ids }) => ({ name, ids })),
  }
  const next = { rev: current.rev + 1, data }
  if (JSON.stringify(data) === JSON.stringify(current.data)) return reply({ rev: current.rev })
  const value = JSON.stringify(next)
  if (value.length > (unified ? 850000 : 400000)) return reply({}, 413)
  await kv.put(key, value)
  return reply({ rev: next.rev })
}
