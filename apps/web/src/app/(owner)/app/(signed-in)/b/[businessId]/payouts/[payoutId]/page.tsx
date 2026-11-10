import type { Metadata } from "next";

import { PayoutPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Payout" };

export default function Page() {
  return <PayoutPage />;
}
