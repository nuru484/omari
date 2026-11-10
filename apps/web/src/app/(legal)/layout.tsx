import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";

import "../globals.css";

import { fontVariables } from "@/lib/fonts";

export const metadata: Metadata = {
  title: { default: "Omari", template: "%s · Omari" },
};

// The landing and legal pages (UI-SPEC 2.8). Light only. Rendered per
// request so the page's scripts carry the CSP nonce (proxy.ts).
export default async function LegalLayout({
  children,
}: {
  children: ReactNode;
}) {
  await connection();
  return (
    <html lang="en-GH" className={fontVariables}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
