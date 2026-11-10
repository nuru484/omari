import type { Metadata } from "next";

import { WalletCasePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Wallet change" };

export default function Page() {
  return <WalletCasePage />;
}
