import type { Metadata } from "next";

import { ReconciliationRunPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Reconciliation run" };

export default function Page() {
  return <ReconciliationRunPage />;
}
