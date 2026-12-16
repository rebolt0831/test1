import { source, fromPage } from "../_lib/covers.js"

export async function onRequestGet({ request, env }) {
  const kv = env.SCENEAGB_KV
  const id = new URL(request.url).searchParams.get("id")
  const items = await kv.get("community:v1", "json")
  const post = source(items?.find((item) => item.type === "edit" && item.id === id)?.url)
  if (!post) return new Response(null, { status: 404 })
  const key = "cover:" + post.id
  const cached = await kv.getWithMetadata(key, "arrayBuffer")
  let image = cached.value && { bytes: cached.value, type: cached.metadata.type }
  if (!image) {
    const pending = await kv.getWithMetadata("preview:" + post.id, "arrayBuffer")
    if (pending.value) image = { bytes: pending.value, type: pending.metadata.type }
    else {
      // Covers imported for edits published before the tracker saved previews.
      const asset = await env.ASSETS.fetch(new URL("/images/showcase/" + post.id + ".jpg", request.url))
      if (asset.ok && asset.headers.get("content-type")?.startsWith("image/jpeg")) return asset
    }
    if (!image && !(await kv.get("missing:" + post.id))) {
      image = await fromPage(post).catch(() => null)
      if (!image) await kv.put("missing:" + post.id, "1", { expirationTtl: 900 })
    }
    if (!image) return new Response(null, { status: 404 })
    await kv.put(key, image.bytes, { metadata: { type: image.type } }).catch(() => {})
  }
  return new Response(image.bytes, {
    headers: {
      "Content-Type": image.type,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
