import type { Metadata } from "next";
import { connection } from "next/server";

import "./globals.css";

import { BrandLogo } from "@/components/brand-mark";
import { ErrorState } from "@/components/error-state";
import { fontVariables } from "@/lib/fonts";

export const metadata: Metadata = { title: "Not found · Omari" };

// Rendered per request so its scripts carry the CSP nonce (proxy.ts).
export default async function GlobalNotFound() {
  await connection();
  return (
    <html lang="en-GH" className={fontVariables}>
      <body className="flex min-h-dvh flex-col items-center justify-center">
        <BrandLogo className="h-10 w-auto" />
        <ErrorState
          code="404"
          title="We could not find that page"
          description="Check the address. If someone sent you this link, ask them for it again."
        />
      </body>
    </html>
  );
}
