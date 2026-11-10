import type { Metadata } from "next";

import { WalletQueuePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Wallet changes" };

export default function Page() {
  return <WalletQueuePage />;
}
