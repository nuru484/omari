import type { MetadataRoute } from "next";

import { PAGES, siteUrl } from "@/lib/site";

/** The pages anyone may find. The app, the console and payment links are not among them. */
export default function sitemap(): MetadataRoute.Sitemap {
  return Object.entries(PAGES).map(([path, { priority }]) => ({
    changeFrequency: "monthly" as const,
    priority,
    url: `${siteUrl}${path === "/" ? "" : path}`,
  }));
}
