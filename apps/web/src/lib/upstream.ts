/** The API's own address: where this server sends what browsers ask of /api. */
export const API = (
  process.env.API_INTERNAL_URL ?? "http://localhost:4000"
).replace(/\/+$/, "");

/**
 * Names the visitor to the API, so its limits count by the person and not
 * by this server (design 5.3, 7.13). The API believes it only with the key
 * both sides hold; without one, nothing is sent.
 */
export function vouch(incoming: Headers): Record<string, string> {
  const key = process.env.WEB_PROXY_KEY;
  // The last address is the one the proxy in front of this server added
  // itself; anything before it came from the caller and could be invented.
  const visitor = incoming.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return key && visitor
    ? { "x-omari-client": visitor, "x-omari-proxy-key": key }
    : {};
}
