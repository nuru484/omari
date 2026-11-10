import type { Metadata } from "next";

import { ReceiveStockPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Receive stock" };

export default function Page() {
  return <ReceiveStockPage />;
}
