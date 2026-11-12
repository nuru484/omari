import type { Metadata } from "next";
import type { ReactNode } from "react";

import "../globals.css";

import { AppDocument } from "@/components/app-document";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: { default: "Omari", template: "%s · Omari" },
  robots: { index: false, follow: false },
};

// The owner and manager web (UI-SPEC 2.2). Its rail arrives with its pages.
export default function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <AppDocument>
      <header className="app-topbar flex h-14 items-center justify-between border-b bg-card px-4">
        <span className="font-display text-lg font-bold text-primary-strong">
          Omari
        </span>
        <ThemeToggle />
      </header>
      {children}
    </AppDocument>
  );
}
