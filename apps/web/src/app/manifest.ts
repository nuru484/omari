import type { MetadataRoute } from "next";

import { BRAND_BLACK } from "@omari/core";

import { site } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    background_color: "#fdf9f0",
    categories: ["business", "finance", "shopping"],
    description: site.description,
    display: "standalone",
    icons: [
      { sizes: "192x192", src: "/icons/icon-192.png", type: "image/png" },
      { sizes: "512x512", src: "/icons/icon-512.png", type: "image/png" },
      {
        purpose: "maskable",
        sizes: "512x512",
        src: "/icons/icon-maskable-512.png",
        type: "image/png",
      },
    ],
    lang: "en-GH",
    name: site.name,
    short_name: site.name,
    start_url: "/",
    theme_color: BRAND_BLACK,
  };
}
