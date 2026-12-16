import { verifySession, getCookie, isLiveAdmin } from "../_lib/session.js"
import { remember, invalidate } from "../_lib/edge.js"
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
export async function onRequest({ request, env }) {
  const kv = env.SCENEAGB_KV
  if (!kv) return reply({}, 503)
  const read = async () => (await kv.get("site-content:v1", "json")) || { rev: 0, values: {} }
  if (request.method === "GET") return reply(await remember(request, "site", 30, read))
  if (request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin)
    return reply({}, 403)
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!(await isLiveAdmin(user, env))) return reply({ error: "Team access required" }, 403)
  const current = await read()
  const body = await request.json()
  if (body.rev !== current.rev)
    return reply({ error: "Page content changed. Reload before editing." }, 409)
  const values = {}
  for (const [key, value] of Object.entries(body.values)) {
    if (
      !/^[a-z][a-zA-Z0-9]{0,45}$/.test(key) ||
      typeof value !== "string" ||
      value.length > 1500 ||
      (/Url$/.test(key) && (!/^https:\/\//i.test(value) || !URL.canParse(value)))
    )
      return reply({ error: "Check " + key }, 400)
    values[key] = value
  }
  const next = { rev: current.rev + 1, values }
  await kv.put("site-content:v1", JSON.stringify(next))
  await invalidate(request, "site")
  return reply(next)
}
