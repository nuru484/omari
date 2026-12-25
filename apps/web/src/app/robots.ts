import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

// A business's pages and the console also say noindex themselves; a payment
// or receipt link names one sale, and is nobody's to crawl.
export default function robots(): MetadataRoute.Robots {
  return {
    host: siteUrl,
    rules: {
      allow: ["/", "/app/start"],
      disallow: [
        "/api/",
        "/app/",
        "/console",
        "/pay/",
        "/r/",
        "/shop/",
        "/stop/",
      ],
      userAgent: "*",
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
