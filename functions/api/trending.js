import { catalogue, visibleCatalogue } from "../_lib/edge.js"
// Cache only ranked public titles. Never return counts or exclusive pack data.
export async function onRequestGet({ request, env, waitUntil }) {
  const empty = () => Response.json([])
  if (!env.CF_ACCOUNT_ID || !env.CF_ANALYTICS_TOKEN || !env.SCENEAGB_KV) return empty()
  try {
    const { packs, version } = visibleCatalogue(await catalogue(request, env.SCENEAGB_KV))
    const key = new Request(new URL("/api/trending?ranking=4&v=" + version, request.url))
    const hit = await caches.default.match(key)
    if (hit) return hit
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
      {
        method: "POST",
        headers: { Authorization: "Bearer " + env.CF_ANALYTICS_TOKEN },
        body: "SELECT blob1 AS kind, blob2 AS pack, SUM(_sample_interval * double1) AS n FROM sceneagb_analytics WHERE blob1 IN ('download','view') AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY kind, pack ORDER BY n DESC LIMIT 1500 FORMAT JSON",
      },
    )
    if (!res.ok) return empty()
    const titles = new Set(
      packs.map((p) =>
        (
          p.title?.trim() ||
          p.img
            .split("/")
            .pop()
            .replace(/\.\w+$/, "")
            .replace(/([a-zA-Z ])0$/, "$1")
            .replaceAll("_", " ")
            .trim()
        ).slice(0, 120),
      ),
    )
    const activity = new Map()
    for (const { pack, kind, n } of (await res.json()).data) {
      if (!titles.has(pack)) continue
      const stats = activity.get(pack) || { download: 0, view: 0 }
      stats[kind] = Number(n)
      activity.set(pack, stats)
    }
    // Downloads lead. Views break ties and fill out quiet weeks.
    const result = [...activity]
      .sort(([, a], [, b]) => b.download - a.download || b.view - a.view)
      .map(([title]) => title)
    const response = Response.json(result, { headers: { "Cache-Control": "public, max-age=900" } })
    waitUntil(caches.default.put(key, response.clone()))
    return response
  } catch {
    return empty()
  }
}
