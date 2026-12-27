import { invalidate, publicCover } from "./edge.js"

export function source(url) {
  const tik = /^https:\/\/(?:www\.)?tiktok\.com\/@([\w.]+)\/video\/(\d{15,24})(?:[/?#]|$)/i.exec(url)
  if (tik) return { id: tik[2], page: "https://www.tiktok.com/@" + tik[1] + "/video/" + tik[2] }
  const ig = /^https:\/\/(?:www\.)?instagram\.com\/(?:reels?|p)\/([\w-]{5,32})(?:[/?#]|$)/i.exec(url)
  if (ig) return { id: "ig-" + ig[1], page: "https://www.instagram.com/" + (/\.com\/p\//i.test(url) ? "p/" : "reel/") + ig[1] + "/" }
}

export function publishedIds(items) {
  return new Set(items.filter((item) => item.type === "edit").map((item) => source(item.url)?.id).filter(Boolean))
}

export async function removeCover(kv, id) {
  await Promise.all(["cover:", "preview:", "missing:"].map((prefix) => kv.delete(prefix + id)))
}

export async function imageData(url) {
  if (!url) return
  const u = new URL(url)
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !/\.(?:tiktokcdn(?:-eu|-us)?\.com|tiktok\.com|cdninstagram\.com|fbcdn\.net|byteoversea\.com|tiktokv\.com)$/.test(
      u.hostname,
    )
  )
    return
  const response = await fetch(u.href, { redirect: "error", signal: AbortSignal.timeout(8000) })
  const type = response.headers.get("content-type")?.split(";")[0]
  if (
    !response.ok ||
    !/^image\/(jpeg|png|webp|avif)$/.test(type) ||
    Number(response.headers.get("content-length")) > 2000000
  )
    return
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength && bytes.byteLength <= 2000000) return { bytes, type }
}

export async function fromPage(post) {
  const response = await fetch(post.page, { redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (response?.ok) {
    const html = await response.text()
    const cover = html.match(/"cover"\s*:\s*("(?:\\.|[^"\\])*")/)?.[1]
    const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i)?.[1]
    const url = !post.id.startsWith("ig-") && cover ? JSON.parse(cover) : og?.replaceAll("&amp;", "&")
    const image = await imageData(url).catch(() => null)
    if (image) return image
  }
  if (!post.id.startsWith("ig-")) {
    const embed = await fetch("https://www.tiktok.com/oembed?url=" + encodeURIComponent(post.page), {
      signal: AbortSignal.timeout(8000),
    })
    if (embed.ok) return imageData((await embed.json()).thumbnail_url)
  }
}

export function trimShowcase(items, incoming) {
  const overflow = items.filter(item => item.type === "edit").slice(24 - incoming)
  for (const old of overflow) items.splice(items.indexOf(old), 1)
  return overflow.map(old => old.id)
}

export async function saveBoard(kv, request, items, previous) {
  await kv.put("community:v1", JSON.stringify(items))
  await invalidate(request, "board")
  const current = publishedIds(items)
  for (const id of previous) {
    if (current.has(id)) continue
    await publicCover(request, id).then(({ cache, key }) => cache.delete(key)).catch(() => {})
    await removeCover(kv, id).catch(() => console.warn("Cover cleanup pending", id))
  }
}
