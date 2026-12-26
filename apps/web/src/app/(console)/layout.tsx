import type { Metadata } from "next";
import type { ReactNode } from "react";

import "../globals.css";

import { AppDocument } from "@/components/app-document";
import { BrandLogo } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: { default: "Omari console", template: "%s · Omari console" },
  robots: { index: false, follow: false },
};

// The operator console (UI-SPEC 2.3). Its bar is inverted and says what it
// is, so an operator never mistakes it for a merchant's view.
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <AppDocument>
      <header className="app-topbar flex h-17 items-center justify-between gap-3 bg-foreground px-4 text-background">
        <span className="flex min-w-0 items-center gap-2 font-display text-lg font-bold">
          <BrandLogo className="h-7 w-auto" />{" "}
          <span className="font-normal">operator console</span>
        </span>
        <div className="[&_button]:text-background [&_button:hover]:bg-background/15">
          <ThemeToggle />
        </div>
      </header>
      {children}
    </AppDocument>
  );
}
