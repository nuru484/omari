import type { Metadata } from "next";

import { BankBusinessPage } from "@/components/bank/pages";

export const metadata: Metadata = { title: "Business" };

export default function Page() {
  return <BankBusinessPage />;
}
