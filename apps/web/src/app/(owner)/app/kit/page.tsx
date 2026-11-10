import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { KitReference } from "@/components/kit-reference";

export const metadata: Metadata = { title: "Kit reference" };

// UI-SPEC 4.0 item 2: every web component in Omari's tokens. Shown locally,
// on previews and on staging; never in production.
export default function KitPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <KitReference />;
}
