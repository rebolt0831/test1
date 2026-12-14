// Cache only ranked public titles. Never return counts or exclusive pack data.
export async function onRequestGet({ request, env, waitUntil }) {
  const empty = () => Response.json([])
  if (!env.CF_ACCOUNT_ID || !env.CF_ANALYTICS_TOKEN || !env.SCENEAGB_KV) return empty()
  const key = new Request(new URL("/api/trending", request.url))
  const hit = await caches.default.match(key)
  if (hit) return hit
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
      {
        method: "POST",
        headers: { Authorization: "Bearer " + env.CF_ANALYTICS_TOKEN },
        body: "SELECT blob2 AS pack, SUM(_sample_interval * double1) AS n FROM sceneagb_analytics WHERE blob1 = 'download' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY pack ORDER BY n DESC LIMIT 500 FORMAT JSON",
      },
    )
    if (!res.ok) return empty()
    const packs = (await env.SCENEAGB_KV.get("packs", "json")) || []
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
    const result = (await res.json()).data.map((r) => r.pack).filter((t) => titles.has(t))
    const response = Response.json(result, { headers: { "Cache-Control": "public, max-age=900" } })
    waitUntil(caches.default.put(key, response.clone()))
    return response
  } catch {
    return empty()
  }
}
