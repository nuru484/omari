import type { Metadata } from "next";

import { BankAccessPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Bank access" };

export default function Page() {
  return <BankAccessPage />;
}
