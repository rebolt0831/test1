// GET /api/me
// Returns { loggedIn, username, hasAccess } based on the session cookie.

import { verifySession, getCookie } from "../_lib/session.js";
import { avatarFields } from "../_lib/avatar.js";
import { plateKey, registerPlate } from "../_lib/plates.js";
import { remember } from "../_lib/edge.js";

export async function onRequestGet({ request, env, waitUntil }) {
  const token = getCookie(request, "session");
  const payload = await verifySession(token, env.SESSION_SECRET);
  const headers = { "Content-Type": "application/json", "Cache-Control": "private, no-store" };
  if (payload && new URL(request.url).searchParams.has("avatar")) {
    const id = payload.id;
    if (!env.DISCORD_BOT_TOKEN || !/^\d+$/.test(id)) return Response.json({}, { status: 503, headers });
    // Only cache display fields, never the session, roles or full Discord response.
    const guild = env.DISCORD_GUILD_ID
    const appearance = await remember(request, "appearance-" + (guild || "global") + "-" + id, 240, async () => {
      const discord = path => fetch("https://discord.com/api/v10/" + path, {
        headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN },
        signal: AbortSignal.timeout(5000),
      });
      let member;
      if (guild) {
        const res = await discord("guilds/" + guild + "/members/" + id);
        if (res.ok) member = await res.json();
        else if (res.status !== 404) return null;
      }
      let user = member?.user;
      if (!user) {
        const res = await discord("users/" + id);
        if (!res.ok) return null;
        user = await res.json();
      }
      if (user.id !== id) return null;
      return { ...avatarFields(user, member, guild), displayName: member?.nick || user.global_name || user.username };
    }).catch(() => null);
    const key = await plateKey(env, appearance?.nameplate)
    if (key) {
      appearance.nameplate.webp = key
      waitUntil(registerPlate(env, appearance.nameplate, false).catch(() => console.warn("Nameplate refresh unavailable")))
    }
    return Response.json(appearance ? { id, loginAt: payload.loginAt || 0, ...appearance } : {}, { status: appearance ? 200 : 503, headers });
  }

  const body = payload
    ? {
        loggedIn: true,
        loginAt: payload.loginAt || 0,
        serverAvatar: payload.serverAvatar || null,
        id: payload.id,
        username: payload.username,
        displayName: payload.displayName || payload.username,
        avatar: payload.avatar || null,
        avatarDecoration: payload.avatarDecoration || null,
        nameplate: payload.nameplate || null,
        inServer: !!payload.inServer,
        hasAccess: !!payload.hasAccess,
        hasExclusive: !!payload.hasExclusive,
        isAdmin: ["owner","admin"].includes(payload.role),
        role: payload.role || null,
      }
    : { loggedIn: false };

  const key = await plateKey(env, body.nameplate)
  if (key) body.nameplate.webp = key
  if (token && !payload) headers["Set-Cookie"] = "session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
  return new Response(JSON.stringify(body), { headers });
}
