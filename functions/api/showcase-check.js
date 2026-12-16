import { imageData } from "../_lib/covers.js"
const issuer = "https://token.actions.githubusercontent.com"
const workflow = "rebolt0831/test1/.github/workflows/showcase.yml@refs/heads/main"
const sources = [
  {
    name: "TikTok",
    actor: "deepmine~tiktok-video-search",
    event: "apify-default-dataset-item",
    count: 7,
    cap: 0.00175,
    input: {
      keywords: ["sceneagb"],
      maxVideosPerKeyword: 7,
      sortOrder: "mostRecent",
      datePosted: "today",
      relatedKeywords: false,
    },
  },
  {
    name: "Instagram",
    actor: "laptime~instagram-search-scraper",
    event: "post",
    count: 3,
    cap: 0.00045,
    input: {
      keywords: ["sceneagb"],
      resultsLimit: 3,
      resultType: "posts",
      sortBy: "newest",
      onlyPostsNewerThan: "1 day",
      requireKeywordInCaption: true,
      expandRelatedKeywords: false,
    },
  },
]
const perCheck = sources.reduce((sum, source) => sum + source.cap, 0)
const decode = (value) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const encoder = new TextEncoder()
async function scheduled(request) {
  try {
    const [header, body, sig] = request.headers
      .get("Authorization")
      .replace(/^Bearer /, "")
      .split(".")
    const parse = (value) => JSON.parse(new TextDecoder().decode(decode(value)))
    const { kid, alg } = parse(header),
      claims = parse(body),
      now = Date.now() / 1000
    if (
      alg !== "RS256" ||
      claims.iss !== issuer ||
      claims.aud !== "sceneagb-showcase" ||
      claims.workflow_ref !== workflow ||
      !["schedule", "workflow_dispatch", "push"].includes(claims.event_name) ||
      !(claims.exp > now && claims.nbf <= now + 10)
    )
      return false
    const { keys } = await (await fetch(issuer + "/.well-known/jwks")).json()
    const key = await crypto.subtle.importKey(
      "jwk",
      keys.find((k) => k.kid === kid),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    )
    return crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decode(sig),
      encoder.encode(header + "." + body),
    )
  } catch {
    return false
  }
}

function candidate(row, start, now, platform) {
  const instagram = platform === "Instagram"
  const date = Date.parse(instagram ? row.timestamp : row.postedAt)
  const caption = String(row.caption || "")
  const match = instagram
    ? /^https:\/\/(?:www\.)?instagram\.com\/(?:reel|p)\/([\w-]{5,32})(?:[?#/]|$)/i.exec(row.url)
    : /^https:\/\/(?:www\.)?tiktok\.com\/@([\w.]{1,40})\/video\/(\d{15,24})(?:[?#/]|$)/i.exec(
        row.videoUrl,
      )
  if (
    !match ||
    !(date > start && date <= now && date >= now - 86400000) ||
    !/(?:^|[^a-z0-9_])sceneagb(?![a-z0-9_])/i.test(caption)
  )
    return null
  const username = instagram ? row.ownerUsername : match[1]
  if (!username || !/^[\w.]{1,40}$/.test(username)) return null
  const id = instagram ? "ig-" + match[1] : match[2]
  return {
    id,
    platform,
    credit: "@" + username,
    url: instagram
      ? "https://www.instagram.com/reel/" + match[1] + "/"
      : "https://www.tiktok.com/@" + username + "/video/" + id,
    caption: caption.slice(0, 500),
    date,
  }
}

export async function onRequestPost({ request, env }) {
  if (!(await scheduled(request))) return new Response("Forbidden", { status: 403 })
  if (!env.APIFY_TOKEN) return new Response("Awaiting Apify configuration")
  return check(env)
}

export async function check(env) {
  const kv = env.SCENEAGB_KV
  const now = Date.now()
  const state = (await kv.get("tracker:state", "json")) || { start: now }
  const reserved = await kv.get("tracker:reservation", "json")
  if (reserved && (!state.checked || reserved.checked > state.checked)) Object.assign(state, reserved)
  if (reserved && now - reserved.checked < 25 * 60000) return new Response("Already checked")
  state.checked = now
  const finish = async (status, code = 200) => {
    state.status = status
    await kv.put("tracker:state", JSON.stringify(state))
    return new Response(status, { status: code })
  }
  const api = async (path, body) => {
    const res = await fetch("https://api.apify.com/v2/" + path, {
      headers: { Authorization: "Bearer " + env.APIFY_TOKEN.trim(), "Content-Type": "application/json" },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
    })
    if (!res.ok) throw new Error("HTTP " + res.status)
    return res.json()
  }
  try {
    const { data } = await api("users/me/limits")
    let used = data.current?.monthlyUsageUsd
    const limit = data.limits?.maxMonthlyUsageUsd
    let cycle = data.monthlyUsageCycle || data.usageCycle
    if (!cycle || !Number.isFinite(used)) {
      const monthly = (await api("users/me/usage/monthly")).data
      cycle = monthly.usageCycle
      used = monthly.totalUsageCreditsUsd
    }
    const { startAt, endAt } = cycle || {}
    if (!Number.isFinite(used) || used < 0) return finish("Paused - no valid usage figure", 503)
    if (!Number.isFinite(limit) || limit <= 0) return finish("Paused - missing monthly limit", 503)
    if (limit > 5) return finish("Paused - monthly limit exceeds free allowance", 503)
    if (!(Date.parse(startAt) <= now && now <= Date.parse(endAt)))
      return finish("Paused - invalid billing dates", 503)
    state.used = used
    if (state.cycle !== startAt) {
      state.cycle = startAt
      state.runs = 0
    }
    // Reserve the entire per-run cap even if usage reporting is delayed or a run fails.
    if (Math.max(used, state.runs * perCheck) + perCheck > Math.min(4, limit - 1))
      return finish("Paused for the monthly credit reserve")
  } catch (error) {
    const reason = /^HTTP \d{3}$/.test(error.message)
      ? error.message
      : error instanceof SyntaxError
        ? "invalid JSON"
        : "connection or token format error"
    return finish("Paused - Apify limits " + reason, 503)
  }
  state.runs++
  await kv.put(
    "tracker:reservation",
    JSON.stringify({ cycle: state.cycle, runs: state.runs, checked: now, start: state.start }),
  )
  async function search({ name, actor, event, cap, count, input }) {
    const pricing = (await api("acts/" + actor)).data.pricingInfos
      .filter((p) => Date.parse(p.startedAt) <= now)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0]
    const price =
      pricing.pricingPerEvent.actorChargeEvents[event].eventTieredPricingUsd.FREE.tieredEventPriceUsd
    if (
      pricing.pricingModel !== "PAY_PER_EVENT" ||
      pricing.isPPEPlatformUsagePaidByUser ||
      pricing.minimalMaxTotalChargeUsd > cap ||
      !(price > 0 && price * count <= cap + 1e-10)
    )
      throw Error()
    const rows = await api(
      "acts/" +
        actor +
        "/run-sync-get-dataset-items?maxTotalChargeUsd=" +
        cap +
        "&timeout=90&limit=" +
        count,
      input,
    )
    const seen = new Set()
    for (const row of rows.slice(0, count)) {
      const item = candidate(row, state.start, now, name)
      if (!item || seen.has(item.id)) continue
      seen.add(item.id)
      const key = "tracker:clip:" + item.id
      if (await kv.get(key)) continue
      const cover = await imageData(name === "Instagram" ? row.displayUrl : row.cover).catch(() => null)
      if (cover)
        await kv
          .put("preview:" + item.id, cover.bytes, {
            metadata: { type: cover.type },
            expirationTtl: 1209600,
          })
          .catch(() => {})
      await kv.put(key, JSON.stringify(item), {
        metadata: { id: item.id, date: item.date, credit: item.credit },
      })
    }
  }
  const results = await Promise.allSettled(sources.map(search))
  const failed = sources.filter((_, i) => results[i].status === "rejected")
  if (failed.length)
    return finish(
      "Check failed for " +
        failed.map((s) => s.name).join(" and ") +
        ". Check Apify pricing and run logs.",
      502,
    )
  return finish("TikTok and Instagram checked")
}
