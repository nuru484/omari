"use client";

import { ThemeProvider } from "next-themes";
import { type ReactNode, useState } from "react";
import { Provider } from "react-redux";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { makeStore } from "@/redux/store";

/**
 * The signed-in surfaces' client context: theme, store, tooltips, toasts.
 * The nonce reaches next-themes' inline first-paint script.
 */
export function Providers({
  children,
  nonce,
}: {
  children: ReactNode;
  nonce: string | undefined;
}) {
  const [store] = useState(makeStore);
  return (
    <ThemeProvider
      attribute="class"
      disableTransitionOnChange
      {...(nonce ? { nonce } : {})}
    >
      <Provider store={store}>
        <TooltipProvider>
          {children}
          <Toaster />
        </TooltipProvider>
      </Provider>
    </ThemeProvider>
  );
}
