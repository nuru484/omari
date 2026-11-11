import type { Metadata } from "next";

import { TransfersPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Transfers" };

export default function Page() {
  return <TransfersPage />;
}
