import type { Metadata } from "next";

import { PayoutsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Payouts" };

export default function Page() {
  return <PayoutsPage />;
}
