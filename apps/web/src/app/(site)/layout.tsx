import type { Metadata, Viewport } from "next";
import { BRAND_BLACK } from "@omari/core";
import { connection } from "next/server";
import type { ReactNode } from "react";

import "../globals.css";

import { SiteJsonLd } from "@/components/site/json-ld";
import { SiteShell } from "@/components/site/site-shell";
import { fontVariables } from "@/lib/fonts";
import { readOffers } from "@/lib/offers-api";
import { siteMetadata, siteRobots } from "@/lib/page-metadata";
import { STAND_IN_CONTACT } from "@/lib/site";

export const generateMetadata = async (): Promise<Metadata> => ({
  ...siteMetadata,
  robots: await siteRobots(),
});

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
  const contact = (await readOffers())?.contact ?? null;
  return (
    <html lang="en-GH" className={fontVariables}>
      <body className="min-h-dvh">
        <SiteShell contact={contact ?? STAND_IN_CONTACT}>{children}</SiteShell>
        <SiteJsonLd contact={contact} />
      </body>
    </html>
  );
}
