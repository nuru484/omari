import type { Metadata } from "next";

import { CustomerCreditBookPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Credit book" };

export default function Page() {
  return <CustomerCreditBookPage />;
}
