// GET /api/me
// Returns { loggedIn, username, hasAccess } based on the session cookie.

import { verifySession, getCookie } from "../_lib/session.js";
import { avatarFields } from "../_lib/avatar.js";
import { remember } from "../_lib/edge.js";

export async function onRequestGet({ request, env }) {
  const token = getCookie(request, "session");
  const payload = await verifySession(token, env.SESSION_SECRET);
  const headers = { "Content-Type": "application/json", "Cache-Control": "private, no-store" };
  if (payload && new URL(request.url).searchParams.has("avatar")) {
    const id = payload.id;
    if (!env.DISCORD_BOT_TOKEN || !/^\d+$/.test(id)) return Response.json({}, { status: 503, headers });
    // Cache only public image fields. Never cache the session or Discord response.
    const images = await remember(request, "avatar-" + id, 240, async () => {
      const res = await fetch("https://discord.com/api/v10/users/" + id, {
        headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const user = await res.json();
      return user.id === id ? avatarFields(user) : null;
    }).catch(() => null);
    return Response.json(images ? { id, ...images } : {}, { status: images ? 200 : 503, headers });
  }

  const body = payload
    ? {
        loggedIn: true,
        id: payload.id,
        username: payload.username,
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

  if (token && !payload) headers["Set-Cookie"] = "session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
  return new Response(JSON.stringify(body), { headers });
}
