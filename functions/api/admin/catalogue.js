import { verifySession, getCookie, liveRole } from "../../_lib/session.js"
import { catalogue } from "../../_lib/edge.js"

export async function onRequestGet({ request, env }) {
  const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
  const headers = { "Cache-Control": "private, no-store" }
  if (!await liveRole(user, env)) return Response.json({}, { status: 403, headers })
  const exclusive = new URL(request.url).searchParams.has("exclusive")
  const data = await catalogue(request, env.SCENEAGB_KV, exclusive)
  if (!exclusive && !data.packs) return Response.json({}, { status: 503, headers })
  return Response.json({ packs: [], categories: [], ...data }, { headers })
}
