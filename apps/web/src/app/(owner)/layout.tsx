import type { Metadata } from "next";
import type { ReactNode } from "react";

import "../globals.css";

import { AppDocument } from "@/components/app-document";
import { BrandLogo } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: { default: "Omari", template: "%s · Omari" },
  robots: { index: false, follow: false },
};

// The owner and manager web (UI-SPEC 2.2). Its rail arrives with its pages.
export default function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <AppDocument>
      <header className="app-topbar flex h-17 items-center justify-between border-b bg-card px-4">
        <span className="flex items-center gap-2 font-display text-lg font-bold">
          <BrandLogo className="h-7 w-auto" />
        </span>
        <ThemeToggle />
      </header>
      {children}
    </AppDocument>
  );
}
