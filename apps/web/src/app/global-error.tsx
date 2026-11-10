"use client";

import "./globals.css";

import RouteError from "@/components/route-error";

// Replaces a root layout that failed, so it carries its own document.
export default function GlobalError(props: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <html lang="en-GH">
      <body>
        <title>Something went wrong · Omari</title>
        <RouteError {...props} />
      </body>
    </html>
  );
}
