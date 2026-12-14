import { verifySession, getCookie } from "../_lib/session.js"

const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } })
export async function onRequest({ request, env }) {
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!user?.id) return reply({}, 401)
  const kv = env.SCENEAGB_KV
  if (!kv) return reply({}, 503)
  const url = new URL(request.url)
  const key = "library:v1:" + user.id + (url.searchParams.has("exclusive") ? ":exclusive" : ":main")
  const current = (await kv.get(key, "json")) || { rev: 0, data: {} }
  if (request.method === "GET") return reply({ ...current, owner: user.id })
  if (request.method !== "POST" || request.headers.get("Origin") !== url.origin) return reply({}, 403)
  const body = await request.json().catch(() => null)
  if (!body || body.owner !== user.id) return reply({}, 403)
  if (body.rev !== current.rev) return reply(current, 409)
  const ids = (a) =>
    Array.isArray(a) && a.length <= 1000 && a.every((x) => typeof x === "string" && x.length <= 320)
  const d = body.data
  if (
    !d ||
    !ids(d.fav) ||
    !ids(d.history) ||
    !ids(d.following) ||
    !Array.isArray(d.collections) ||
    d.collections.length > 200 ||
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
  const value = JSON.stringify(next)
  if (value.length > 400000) return reply({}, 413)
  await kv.put(key, value)
  return reply({ rev: next.rev })
}
