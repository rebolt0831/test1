import { source, fromPage } from "../_lib/covers.js"
import { verifySession, getCookie, isLiveAdmin } from "../_lib/session.js"

export async function onRequestGet({ request, env }) {
  const kv = env.SCENEAGB_KV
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
    const items = await kv.get("community:v1", "json")
    post = source(items?.find((item) => item.type === "edit" && item.id === params.get("id"))?.url)
  }
  if (!post) return new Response(null, { status: 404 })
  const key = "cover:" + post.id
  const cached = await kv.getWithMetadata(key, "arrayBuffer")
  let image = cached.value && { bytes: cached.value, type: cached.metadata.type }
  if (!image) {
    const pending = await kv.getWithMetadata("preview:" + post.id, "arrayBuffer")
    if (pending.value) image = { bytes: pending.value, type: pending.metadata.type }
    else {
      // Covers imported for edits published before the tracker saved previews.
      for (const ext of ["jpg", "png"]) {
        const asset = await env.ASSETS.fetch(
          new URL("/images/showcase/" + post.id + "." + ext, request.url),
        )
        const type = asset.headers.get("content-type")
        if (asset.ok && /^image\/(jpeg|png)/.test(type)) {
          image = { type, bytes: await asset.arrayBuffer() }
          break
        }
      }
    }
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
  return new Response(image.bytes, {
    headers: {
      "Content-Type": image.type,
      "X-Cover-Storage": cached.value ? "kv" : "import",
      "Cache-Control": review ? "private, no-store" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
