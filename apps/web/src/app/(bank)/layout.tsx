import type { Metadata } from "next";
import type { ReactNode } from "react";

import "../globals.css";

import { AppDocument } from "@/components/app-document";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: { default: "Omari bank access", template: "%s · Omari bank access" },
  robots: { index: false, follow: false },
};

// The banks' pages (UI-SPEC 4.11). The bar says what they are, so nobody
// mistakes them for a merchant's view or the operators' console.
export default function BankLayout({ children }: { children: ReactNode }) {
  return (
    <AppDocument>
      <header className="flex h-14 items-center justify-between gap-3 border-b bg-card px-4">
        <span className="font-display min-w-0 text-lg font-bold text-primary-strong">
          Omari <span className="font-normal text-foreground">bank access</span>
        </span>
        <ThemeToggle />
      </header>
      {children}
    </AppDocument>
  );
}
