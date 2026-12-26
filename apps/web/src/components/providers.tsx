"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider } from "next-themes";
import { type ReactNode, useState } from "react";
import { Provider } from "react-redux";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MenuFolded } from "@/lib/menu-folded";
import { makeStore } from "@/redux/store";

/** Pages drawn in the public site's frame, which has no dark side. */
const LIGHT_ONLY = [
  "/app/sign-in",
  "/app/start",
  "/console/sign-in",
  "/console/setup",
];

/**
 * The signed-in surfaces' client context: theme, store, tooltips, toasts.
 * The nonce reaches next-themes' inline first-paint script.
 */
export function Providers({
  children,
  menuFolded = false,
  nonce,
}: {
  children: ReactNode;
  menuFolded?: boolean;
  nonce: string | undefined;
}) {
  const [store] = useState(makeStore);
  const pathname = usePathname();
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      disableTransitionOnChange
      {...(LIGHT_ONLY.includes(pathname) ? { forcedTheme: "light" } : {})}
      {...(nonce ? { nonce } : {})}
    >
      <Provider store={store}>
        <TooltipProvider>
          <MenuFolded value={menuFolded}>{children}</MenuFolded>
          <Toaster />
        </TooltipProvider>
      </Provider>
    </ThemeProvider>
  );
}
