import { records } from "../_lib/records.js"
import { verifySession, getCookie, isLiveAdmin } from "../_lib/session.js"
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } })
export async function onRequest({ env, request }) {
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  if (!user || !(await isLiveAdmin(user, env))) return reply({}, 403)
  const kv = records(env)
  const prefix = "tracker:clip:"
  if (request.method === "POST" && request.headers.get("Origin") === new URL(request.url).origin) {
    const { id } = await request.json()
    if (!/^(?:\d{15,24}|ig-[\w-]{5,32})$/.test(id) || !(await kv.get(prefix + id))) return reply({}, 404)
    await kv.put(prefix + id, "seen", { expirationTtl: 604800 })
    return reply({ ok: true })
  }
  if (request.method !== "GET") return reply({}, 405)
  const state = await kv.get("tracker:state", "json")
  const queue = []
  let cursor
  do {
    const page = await kv.list({ prefix, cursor })
    for (const key of page.keys) if (key.metadata) queue.push(key.metadata)
    cursor = page.list_complete ? null : page.cursor
  } while (cursor)
  const selected = queue.sort((a, b) => b.date - a.date).slice(0, 20)
  const clips = await Promise.all(
    selected.map(async (item) => {
      const raw = await kv.get(prefix + item.id)
      return raw && raw !== "seen" ? JSON.parse(raw) : null
    }),
  )
  return reply({
    status: !env.APIFY_TOKEN ? "Waiting for Apify setup" : state?.status || "Waiting for first check",
    checked: state?.checked,
    searches: state?.searches,
    used: state?.used,
    total: queue.length,
    clips: clips.filter(Boolean),
  })
}
