import type { Metadata } from "next";

import { WalletPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Payout wallet" };

export default function Page() {
  return <WalletPage />;
}
