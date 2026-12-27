import { records } from "../_lib/records.js"
import { imageData, source, removeCover, publishedIds, trimShowcase, saveBoard } from "../_lib/covers.js"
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
  const date = Date.parse(row.postedAt)
  const caption = String(row.caption || "")
  const post = source(row.videoUrl)
  if (
    !post || post.id.startsWith("ig-") ||
    !(date > start && date <= now && date >= now - 86400000) ||
    !/(?:^|[^a-z0-9_])sceneagb(?![a-z0-9_])/i.test(caption)
  ) return null
  const username = post.page.split("@")[1].split("/")[0]
  if (!username || !/^[\w.]{1,40}$/.test(username)) return null
  const id = post.id
  return {
    id,
    platform,
    credit: "@" + username,
    url: post.page,
    caption: caption.slice(0, 500),
    date,
  }
}

export async function onRequestPost({ request, env }) {
  if (!(await scheduled(request))) return new Response("Forbidden", { status: 403 })
  const params = new URL(request.url).searchParams
  if (params.has("publishPending")) return publishPending(records(env), request)
  if (params.has("covers")) return repairCovers(records(env), request, params.get("covers"))
  if (!env.APIFY_TOKEN) return new Response("Awaiting Apify configuration")
  return check(env, request)
}

// One-time transition for edits collected before automatic publishing.
export async function publishPending(kv, request) {
  const prefix = "tracker:clip:"
  const queue = []
  let cursor
  do {
    const page = await kv.list({ prefix, cursor })
    for (const key of page.keys) if (key.metadata) queue.push(key)
    cursor = page.list_complete ? null : page.cursor
  } while (cursor)
  const items = (await kv.get("community:v1", "json")) || []
  const previous = publishedIds(items)
  const fresh = []
  const processed = []
  for (const key of queue.sort((a,b) => b.metadata.date - a.metadata.date)) {
    const raw = await kv.get(key.name)
    if (!raw || raw === "seen") continue
    const clip = JSON.parse(raw)
    const post = source(clip.url)
    if (!post || prefix + post.id !== key.name || !clip.credit) continue
    if (!previous.has(post.id)) {
      if (fresh.length === 24) break
      fresh.push({id: crypto.randomUUID(), type:"edit", credit:clip.credit, url:post.page})
    }
    processed.push(key.name)
  }
  if (fresh.length) {
    trimShowcase(items, fresh.length)
    if (items.length + fresh.length > 100) throw Error("Board full")
    await saveBoard(kv, request, [...fresh, ...items], previous)
  }
  for (const key of processed) await kv.put(key, "seen", {expirationTtl:604800})
  return Response.json({published:fresh.length, processed:processed.length, remaining:queue.length-processed.length})
}

// The scheduled runner can retrieve covers when the platform returns no image to Pages.
async function repairCovers(kv, request, id) {
  if (!id && kv.pruneExpired) await kv.pruneExpired()
  const published = ((await kv.get("community:v1", "json")) || [])
    .filter((item) => item.type === "edit")
    .map((item) => source(item.url))
    .filter(Boolean)
  if (id) {
    const type = request.headers.get("content-type")
    if (!/^(?:\d{15,24}|ig-[\w-]{5,32})$/.test(id) || !/^image\/(jpeg|png|webp|avif)$/.test(type))
      return new Response(null, { status: 400 })
    const live = published.some((post) => post.id === id)
    if (!live) {
      const raw = await kv.get("tracker:clip:" + id)
      if (!raw || raw === "seen" || source(JSON.parse(raw).url)?.id !== id)
        return new Response(null, { status: 404 })
    }
    const bytes = await request.arrayBuffer()
    if (!bytes.byteLength || bytes.byteLength > 2000000) return new Response(null, { status: 413 })
    await kv.put((live ? "cover:" : "preview:") + id, bytes, {
      metadata: { type },
      ...(live ? {} : { expirationTtl: 1209600 }),
    })
    return new Response(null, { status: 204 })
  }
  const keys = async (prefix) => {
    const rows = []
    let cursor
    do {
      const page = await kv.list({ prefix, cursor })
      rows.push(...page.keys)
      cursor = page.cursor
    } while (cursor)
    return rows
  }
  const [covers, previews, clips] = await Promise.all(["cover:", "preview:", "tracker:clip:"].map(keys))
  // Retry missed removals, including late writes from in-flight thumbnail requests.
  const active = new Set([...published.map((post) => post.id), ...clips.map((key) => key.metadata?.id)])
  const stale = covers.map((key) => key.name.slice(6)).filter((id) => !active.has(id))
  for (const id of stale.slice(0, 3)) await removeCover(kv, id)
  const saved = new Set([...covers, ...previews].map((key) => key.name.split(":")[1]))
  const missing = new Map(published.filter((post) => !saved.has(post.id)).map((post) => [post.id, post]))
  const pending = clips.filter((key) => key.metadata && !saved.has(key.metadata.id))
    .sort((a, b) => b.metadata.date - a.metadata.date).slice(0, 20)
  for (const key of pending) {
    const raw = await kv.get(key.name)
    const post = raw && raw !== "seen" && source(JSON.parse(raw).url)
    if (post && post.id === key.metadata.id) missing.set(post.id, post)
  }
  return Response.json([...missing.values()], { headers: { "Cache-Control": "no-store" } })
}

export async function check(env, request) {
  const kv = records(env)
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
    state.balanceChecked = now
    state.balanceEnd = endAt
    if (state.cycle !== startAt) {
      state.cycle = startAt
      state.runs = 0
      state.reservedUsd = 0
    }
    // Reserve the entire per-run cap even if usage reporting is delayed or a run fails.
    state.reservedUsd ??= state.runs * 0.0022 // previous two-platform cap
    if (Math.max(used, state.reservedUsd) + perCheck > Math.min(4, limit - 1))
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
  state.reservedUsd += perCheck
  await kv.put(
    "tracker:reservation",
    JSON.stringify({ cycle: state.cycle, runs: state.runs, reservedUsd: state.reservedUsd, checked: now, start: state.start }),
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
    const matches = []
    for (const row of rows.slice(0, count)) {
      const item = candidate(row, state.start, now, name)
      if (!item || seen.has(item.id)) continue
      seen.add(item.id)
      const key = "tracker:clip:" + item.id
      if (await kv.get(key)) continue
      matches.push({ item, coverUrl: row.cover || row.thumbnailUrl || row.videoMeta?.coverUrl })
    }
    const result = { returned: Math.min(rows.length, count), matched: seen.size, added: 0 }
    if (!matches.length) return result
    const items = (await kv.get("community:v1", "json")) || []
    const previous = publishedIds(items)
    const fresh = matches.filter(({ item }) => !previous.has(item.id))
      .sort((a, b) => b.item.date - a.item.date)
    if (fresh.length) {
      trimShowcase(items, fresh.length)
      if (items.length + fresh.length > 100) throw Error("Board full")
      items.unshift(...fresh.map(({ item }) => ({
        id: crypto.randomUUID(), type: "edit", credit: item.credit, url: item.url,
      })))
      await saveBoard(kv, request, items, previous)
      result.added = fresh.length
    }
    // Remember even manually published matches so moderation survives the next scan.
    await Promise.all(matches.map(({ item }) =>
      kv.put("tracker:clip:" + item.id, "seen", { expirationTtl: 604800 })))
    for (const { item, coverUrl } of fresh) {
      const cover = await imageData(coverUrl).catch(() => null)
      if (cover) await kv.put("cover:" + item.id, cover.bytes, {
        metadata: { type: cover.type },
      }).catch(() => {})
    }
    return result
  }
  const results = await Promise.allSettled(sources.map(search))
  state.searches = sources.map(({name}, i) => ({ name, ...results[i].value }))
  const failed = sources.filter((_, i) => results[i].status === "rejected")
  if (failed.length)
    return finish(
      "Check failed for " +
        failed.map((s) => s.name).join(" and ") +
        ". Check Apify pricing and run logs.",
      502,
    )
  return finish("TikTok checked")
}
