import type { Metadata } from "next";

import { BankHomePage } from "@/components/bank/pages";

export const metadata: Metadata = { title: "Businesses" };

export default function Page() {
  return <BankHomePage />;
}
