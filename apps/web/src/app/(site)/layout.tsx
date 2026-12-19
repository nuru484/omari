import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";

import "../globals.css";

import { SiteShell } from "@/components/site/site-shell";
import { fontVariables } from "@/lib/fonts";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  description: site.description,
  title: {
    default: "Omari: sales, stock and mobile money for shops in Ghana",
    template: "%s · Omari",
  },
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
      </body>
    </html>
  );
}
