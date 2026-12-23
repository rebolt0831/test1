import { records } from "../_lib/records.js"
// POST /api/request  (multipart form: title, message?, files[] up to 3 images)
// Requires the Verified role. Forwards to a Discord channel webhook,
// including any attached images.

import { verifySession, getCookie, teamRole } from "../_lib/session.js"
import { invalidate } from "../_lib/edge.js"

const MAX_FILES = 3
const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = ["image/png", "image/jpeg", "image/gif", "image/webp"]

async function discord(env, path, patch) {
  const response = await fetch("https://discord.com/api/v10/" + path, {
    method: patch ? "PATCH" : "GET",
    headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" },
    body: patch ? JSON.stringify(patch) : undefined,
  })
  if (!response.ok) {
    console.warn("Discord request check failed", path.split("/")[0], response.status)
    return null
  }
  return response.json()
}

async function requestAccess(env, user) {
  if (!env.DISCORD_GUILD_ID || !env.DISCORD_BOT_TOKEN) return {}
  const roles = (env.DISCORD_EXCLUSIVE_ROLE_IDS || "").split(",").map(id => id.trim()).filter(Boolean)
  const member = await discord(env, "guilds/" + env.DISCORD_GUILD_ID + "/members/" + user.id).catch(() => null)
  const current = Array.isArray(member?.roles) ? member.roles : []
  return {
    unlimited: teamRole(current, user) === "owner",
    priority: Boolean(member?.premium_since || current.some(id => roles.includes(id))),
  }
}

const priorityTagId = "1529273003861348502"

async function confirmTag(env, threadId, tag) {
  if (!/^\d+$/.test(threadId)) return false
  const path = "channels/" + threadId
  const thread = await discord(env, path)
  if (!thread || ![11,12].includes(thread.type) || thread.guild_id !== env.DISCORD_GUILD_ID) return false
  const applied = thread.applied_tags || []
  if (applied.includes(tag)) return true
  if (applied.length >= 5) return false
  const changed = await discord(env, path, { applied_tags: [...applied, tag] })
  return Boolean(changed?.applied_tags?.includes(tag))
}

// Keep the board ID format for voting and moderation. Owners get a unique slot per submission.
const pending = new Set()
async function dailyId(id) {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC" }).format(new Date())
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(day + ":" + id))
  return "daily-" + Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")
}
export async function onRequestPost({ request, env }) {
  const token = getCookie(request, "session")
  const payload = await verifySession(token, env.SESSION_SECRET)

  if (!payload) {
    return json({ error: "not logged in" }, 401)
  }
  if (!payload.id || !payload.hasAccess) {
    return json({ error: "verified members only" }, 403)
  }
  if (request.headers.get("Origin") !== new URL(request.url).origin)
    return json({ error: "Invalid origin" }, 403)
  const kv = records(env)
  if (!kv) return json({ error: "Requests unavailable" }, 503)
  if (!env.DISCORD_WEBHOOK_URL) {
    return json({ error: "webhook not configured" }, 500)
  }

  let form
  try {
    form = await request.formData()
  } catch (e) {
    return json({ error: "bad request" }, 400)
  }

  const title = String(form.get("title") || "")
    .trim()
    .slice(0, 100)
  // Older forms promised that "message" would only be sent to Discord.
  const message = String(form.get("publicDescription") || form.get("message") || "")
    .trim()
    .slice(0, 500)
  if (!title) {
    return json({ error: "title required" }, 400)
  }

  const files = form
    .getAll("files")
    .filter((f) => f && typeof f !== "string")
    .slice(0, MAX_FILES)
  for (const f of files) {
    if (!ALLOWED.includes(f.type)) return json({ error: "only image attachments are allowed" }, 400)
    if (f.size > MAX_BYTES) return json({ error: "images must be under 5 MB" }, 400)
  }

  // Works with BOTH channel types automatically:
  //  - forum channel webhook: creates a new post titled after the request
  //  - normal text channel webhook: sends a regular message
  const buildForm = (forumMode, tag) => {
    let content
    const body = { allowed_mentions: { parse: [] } }
    if (forumMode) {
      body.thread_name = title // becomes the forum post title
      if (tag) body.applied_tags = [tag]
      content = `**Request** from **${payload.username}**`
      if (message) content += `\n${message}`
    } else {
      content = `**New scenepack request** from **${payload.username}**\n**${title}**`
      if (message) content += `\n${message}`
    }
    body.content = content
    const out = new FormData()
    out.append("payload_json", JSON.stringify(body))
    files.forEach((f, i) => out.append(`files[${i}]`, f, f.name || `image${i}.png`))
    return out
  }

  const { unlimited, priority } = await requestAccess(env, payload)
  const id = await dailyId(unlimited ? crypto.randomUUID() : payload.id)
  const key = "request:" + id
  const limit = () =>
    json({ error: "You’ve already requested a pack today. Try again after midnight GMT." }, 429)
  if (pending.has(id)) return limit()
  pending.add(id)
  const description = form.get("publicDescription") ? message : ""
  const summary = { id, title, type: "request", created: Date.now(), hasDescription: !!description }
  if (priority) summary.priority = true
  const entry = { ...summary, description }
  try {
    if (await kv.get(key)) return limit()
    await kv.put(key, JSON.stringify(entry), { metadata: summary })
    await invalidate(request, "requests")
  } catch {
    return json({ error: "Could not publish your request. Please try again later." }, 503)
  } finally {
    pending.delete(id)
  }
  // Publish first so a webhook failure cannot cause repeat submissions.
  let sent = false
  let tagged = false
  try {
    const tag = entry.priority ? (env.DISCORD_PRIORITY_TAG_ID || priorityTagId) : null
    const url = new URL(env.DISCORD_WEBHOOK_URL)
    if (entry.priority) url.searchParams.set("wait", "true")
    const post = (forum, id) => fetch(url.href, { method: "POST", body: buildForm(forum, id) })
    let response = await post(true, tag)
    if (tag && [400, 403].includes(response.status)) response = await post(true)
    if (response.status === 400) response = await post(false)
    sent = response.ok
    if (sent && entry.priority) {
      const message = await response.json()
      tagged = await confirmTag(env, message.channel_id, tag)
    }
  } catch {
    console.warn("Discord request delivery or tag verification failed")
  }
  return json({ ok: true, entry: { ...entry, mine: false, votes: 0 }, sent, tagged })
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}
