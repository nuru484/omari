import type { Metadata } from "next";

import { TransferPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Transfer" };

export default function Page() {
  return <TransferPage />;
}
