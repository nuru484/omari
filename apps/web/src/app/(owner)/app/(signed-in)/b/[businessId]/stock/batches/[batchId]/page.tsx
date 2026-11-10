import type { Metadata } from "next";

import { BatchBuyersPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Who bought this batch" };

export default function Page() {
  return <BatchBuyersPage />;
}
