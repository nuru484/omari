import type { Metadata } from "next";
import type { ReactNode } from "react";

import "../globals.css";

export const metadata: Metadata = {
  title: "Pay with Omari",
  robots: { index: false, follow: false },
};

// The only page a customer sees (UI-SPEC 2.4): one column, light only, no
// custom font and no client state, so it loads fast on a slow connection
// and still reads with scripts blocked.
export default function PayLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GH">
      <body className="min-h-dvh">
        <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col px-4 py-8">
          <div className="flex-1">{children}</div>
          <p className="type-help mt-10 text-center">Secured by Omari</p>
        </main>
      </body>
    </html>
  );
}
