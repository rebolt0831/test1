// Shared helpers for signing/reading the login session cookie.
// Uses the Web Crypto API (available natively in Cloudflare Workers/Pages Functions).

async function getKey(secret) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function toBase64(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

function fromBase64(str) {
  return decodeURIComponent(escape(atob(str)));
}

// Increment to revoke all previously issued website sessions.
const sessionVersion = 2;

export async function signSession(payload, secret) {
  const key = await getKey(secret);
  const body = toBase64(JSON.stringify({ ...payload, sessionVersion }));
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));
  return `${body}.${sig}`;
}

export async function verifySession(token, secret) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;

  try {
    const key = await getKey(secret);
    const sigBytes = Uint8Array.from(atob(sig), (c) => c.charCodeAt(0));
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes,
      new TextEncoder().encode(body)
    );
    if (!valid) return null;

    const payload = JSON.parse(fromBase64(body));
    if (payload.sessionVersion !== sessionVersion || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

export function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? match[1] : null;
}


// Highest matching Discord role wins. The former Team binding is intentionally ignored.
const staff = [
  ["owner", "1217571277452349480"],
  ["admin", "1271935491431858278"],
  ["creator", "1267678045968269323"],
];

export function teamRole(roles, session) {
  // A promotion during a longer member session cannot extend staff access.
  if (session?.staffUntil && Date.now() >= session.staffUntil) return null;
  return staff.find(([,id]) => roles.includes(id))?.[0] || null;
}

export async function liveRole(user, env) {
  if (!user || !env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) return null;
  try {
    const r = await fetch(
      `https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members/${user.id}`,
      { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
    );
    return r.ok ? teamRole((await r.json()).roles || [], user) : null;
  } catch { return null; }
}

export async function isLiveAdmin(user, env) {
  return ["owner","admin"].includes(await liveRole(user, env));
}

export async function isOwner(user, env) {
  return (await liveRole(user, env)) === "owner";
}
