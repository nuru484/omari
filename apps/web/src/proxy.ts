import { type NextRequest, NextResponse } from "next/server";

import { API, vouch } from "./lib/upstream";

/**
 * The browser calls /api on its own host and this server forwards it, so the
 * session cookie is first-party to each host and one realm's cookie never
 * reaches another's (design 3.5). The visitor is named on the way, and
 * nobody but this server can name one.
 */
function forward(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete("x-omari-client");
  headers.delete("x-omari-proxy-key");
  for (const [name, value] of Object.entries(vouch(request.headers)))
    headers.set(name, value);
  const { pathname, search } = request.nextUrl;
  return NextResponse.rewrite(
    new URL(`${API}${pathname.slice("/api".length)}${search}`),
    { request: { headers } },
  );
}

/**
 * A fresh nonce per page, so only scripts this server stamped run. Inline
 * style attributes stay allowed: the kit positions popups with them.
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) return forward(request);
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    // Two frames: a branch's spot on OpenStreetMap, and Cloudflare's check
    // that a person is there.
    "frame-src https://www.openstreetmap.org https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
