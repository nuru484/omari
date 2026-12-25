import type { Metadata, Viewport } from "next";
import { BRAND_BLACK } from "@omari/core";
import { connection } from "next/server";
import type { ReactNode } from "react";

import "../globals.css";

import { SiteJsonLd } from "@/components/site/json-ld";
import { SiteShell } from "@/components/site/site-shell";
import { fontVariables } from "@/lib/fonts";
import { siteMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = siteMetadata;

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: BRAND_BLACK,
};

// The public site and the legal pages (UI-SPEC 2.8). Light only. Rendered
// per request so the page's scripts carry the CSP nonce (proxy.ts).
export default async function SiteLayout({
  children,
}: {
  children: ReactNode;
}) {
  await connection();
  return (
    <html lang="en-GH" className={fontVariables}>
      <body className="min-h-dvh">
        <SiteShell>{children}</SiteShell>
        <SiteJsonLd />
      </body>
    </html>
  );
}
