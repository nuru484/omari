import type { NextConfig } from "next";

// The browser calls /api on its own host and this server forwards it, so the
// session cookie is first-party to each host and one realm's cookie never
// reaches another's (design 3.5).
const api = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(
  /\/+$/,
  "",
);

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    // Location is asked for once, when an owner pins a branch on the map.
    value: "camera=(), microphone=(), geolocation=(self)",
  },
  ...(process.env.NODE_ENV === "production"
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Development only: a phone on the same Wi-Fi or hotspot opens the payment
  // page by this machine's address, which the dev server otherwise refuses.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.20.10.*"],
  // Each route group has its own root layout, so an unmatched URL needs a
  // document of its own.
  experimental: { globalNotFound: true },
  // The gate runs tsc as its own step.
  typescript: { ignoreBuildErrors: true },
  rewrites() {
    return Promise.resolve([
      { source: "/api/:path*", destination: `${api}/:path*` },
    ]);
  },
  headers() {
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
  },
};

export default nextConfig;
