// Named Cache API entries are local to a Cloudflare location. Never store a
// visitor's response, session or library here. Mutations always read KV directly.
async function entry(request, name) {
  const cache = await caches.open("sceneagb-data-v1")
  const key = new Request(new URL("/_internal/" + name, request.url))
  return { cache, key }
}

export async function remember(request, name, seconds, read) {
  const slot = await entry(request, name).catch(() => null)
  if (!slot) return read()
  const { cache, key } = slot
  try {
    const hit = await cache.match(key)
    if (hit) return await hit.json()
  } catch { /* Cache failures must not prevent loading from KV. */ }
  const data = await read()
  if (data != null) {
    await cache.put(key, Response.json(data, {
      headers: { "Cache-Control": "max-age=" + seconds },
    })).catch(() => {})
  }
  return data
}

export async function invalidate(request, ...names) {
  await Promise.allSettled(names.map(async (name) => {
    const { cache, key } = await entry(request, name)
    await cache.delete(key)
  }))
}

export function boardItems(request, kv) {
  return remember(request, "board", 30, () => kv.get("community:v1", "json"))
}

export async function publicCover(request, id) {
  const cache = await caches.open("sceneagb-covers-v1")
  const key = new Request(new URL("/_internal/cover/" + id, request.url))
  return { cache, key }
}

// Every admin save increments site-version. A new version skips old entries
// even if the save happened in a different Cloudflare location.
export async function catalogue(request, kv, exclusive = false) {
  const version = Number(await kv.get("site-version")) || 0
  const prefix = exclusive ? "exclusive-" : ""
  const result = await remember(request, prefix + "catalogue-" + version, 60, async () => {
    const [packs, categories] = await Promise.all([
      kv.get(prefix + "packs", "json"), kv.get(prefix + "categories", "json"),
    ])
    return packs && { packs, categories: categories || [] }
  })
  return { ...result, version }
}

// Filter after reading the shared cache so staff can still restore hidden items.
export function visibleCatalogue({ packs = [], categories = [], version }) {
  const hidden = new Set(categories.filter(c => c.unlisted).map(c => c.name.trim()))
  const listed = categories.filter(c => !c.unlisted)
  const names = new Set(listed.map(c => (typeof c === "string" ? c : c.name).trim()))
  return {
    version,
    categories: listed,
    packs: packs.flatMap(p => {
      if (p.unlisted) return []
      const memberships = [p.category, ...(p.also || [])].map(name => name?.trim())
      if (!memberships.some(name => hidden.has(name))) return [p]
      // Promote the first visible category only in the public response.
      const [category, ...also] = memberships.filter(name => names.has(name) && !hidden.has(name))
      return category ? [{ ...p, category, also }] : []
    }),
  }
}
