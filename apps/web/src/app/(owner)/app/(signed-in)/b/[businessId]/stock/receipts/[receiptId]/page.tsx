import type { Metadata } from "next";

import { ReceiptPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Stock receipt" };

export default function Page() {
  return <ReceiptPage />;
}
