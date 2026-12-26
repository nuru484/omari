import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { MENU_COOKIE } from "@/lib/menu-cookie";
import { fontVariables } from "@/lib/fonts";

/** The document for the owner web and the console: fonts, theme and store. */
export async function AppDocument({ children }: { children: ReactNode }) {
  // The theme's first-paint script is inline, so it carries the nonce.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en-GH" suppressHydrationWarning className={fontVariables}>
      <body className="min-h-dvh">
        <Providers
          nonce={nonce}
          menuFolded={(await cookies()).get(MENU_COOKIE)?.value === "folded"}
        >
          {children}
        </Providers>
      </body>
    </html>
  );
}
