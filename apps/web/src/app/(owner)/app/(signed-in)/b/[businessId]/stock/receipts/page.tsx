import type { Metadata } from "next";

import { ReceiptsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Stock receipts" };

export default function Page() {
  return <ReceiptsPage />;
}
