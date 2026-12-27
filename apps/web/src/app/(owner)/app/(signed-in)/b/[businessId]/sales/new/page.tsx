import type { Metadata } from "next";

import { SellPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Sell" };

export default function Page() {
  return <SellPage />;
}
