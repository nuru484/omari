import type { Metadata } from "next";

import { LegalVersionsPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Legal" };

export default function Page() {
  return <LegalVersionsPage />;
}
