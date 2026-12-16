import { records } from "../_lib/records.js"
import { source, fromPage } from "../_lib/covers.js"
import { boardItems, publicCover } from "../_lib/edge.js"
import { verifySession, getCookie, isLiveAdmin } from "../_lib/session.js"

export async function onRequestGet({ request, env, waitUntil }) {
  const kv = records(env)
  const params = new URL(request.url).searchParams
  const review = params.get("review")
  let post
  if (review) {
    const user = await verifySession(getCookie(request, "session"), env.SESSION_SECRET)
    if (!user || !(await isLiveAdmin(user, env))) return new Response(null, { status: 403 })
    if (!/^(?:\d{15,24}|ig-[\w-]{5,32})$/.test(review)) return new Response(null, { status: 404 })
    const raw = await kv.get("tracker:clip:" + review)
    if (raw && raw !== "seen") post = source(JSON.parse(raw).url)
    if (post?.id !== review) return new Response(null, { status: 404 })
  } else {
    const items = await boardItems(request, kv)
    post = source(items?.find((item) => item.type === "edit" && item.id === params.get("id"))?.url)
  }
  if (!post) return new Response(null, { status: 404 })
  // Only reuse public images after checking that this entry still links to the post.
  const edge = !review && await publicCover(request, post.id).catch(() => null)
  if (edge) {
    const hit = await edge.cache.match(edge.key).catch(() => null)
    if (hit) return hit
  }
  const key = "cover:" + post.id
  const cached = await kv.getWithMetadata(key, "arrayBuffer")
  let image = cached.value && { bytes: cached.value, type: cached.metadata.type }
  if (!image) {
    const pending = await kv.getWithMetadata("preview:" + post.id, "arrayBuffer")
    if (pending.value) image = { bytes: pending.value, type: pending.metadata.type }
    if (!image && !(await kv.get("missing:" + post.id))) {
      image = await fromPage(post).catch(() => null)
      if (!image) await kv.put("missing:" + post.id, "1", { expirationTtl: 900 })
    }
    if (!image) return new Response(null, { status: 404 })
    if (!review || !pending.value)
      await kv
        .put(review ? "preview:" + post.id : key, image.bytes, {
          metadata: { type: image.type },
          ...(review ? { expirationTtl: 1209600 } : {}),
        })
        .catch(() => {})
  }
  const response = new Response(image.bytes, {
    headers: {
      "Content-Type": image.type,
      "Cache-Control": review ? "private, no-store" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  })
  if (edge && waitUntil) waitUntil(edge.cache.put(edge.key, response.clone()).catch(() => {}))
  return response
}
