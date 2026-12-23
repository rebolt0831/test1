// GET /api/me
// Returns { loggedIn, username, hasAccess } based on the session cookie.

import { verifySession, getCookie } from "../_lib/session.js";

export async function onRequestGet({ request, env }) {
  const token = getCookie(request, "session");
  const payload = await verifySession(token, env.SESSION_SECRET);

  const body = payload
    ? {
        loggedIn: true,
        id: payload.id,
        username: payload.username,
        avatar: payload.avatar || null,
        avatarDecoration: payload.avatarDecoration || null,
        inServer: !!payload.inServer,
        hasAccess: !!payload.hasAccess,
        hasExclusive: !!payload.hasExclusive,
        isAdmin: ["owner","admin"].includes(payload.role),
        role: payload.role || null,
      }
    : { loggedIn: false };

  const headers = { "Content-Type": "application/json", "Cache-Control": "private, no-store" };
  if (token && !payload) headers["Set-Cookie"] = "session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
  return new Response(JSON.stringify(body), { headers });
}
