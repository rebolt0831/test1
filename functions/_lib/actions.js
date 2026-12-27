const issuer = "https://token.actions.githubusercontent.com"
const decode = (value) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const encoder = new TextEncoder()
export async function scheduled(request, workflow, audience) {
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
      claims.aud !== audience ||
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
