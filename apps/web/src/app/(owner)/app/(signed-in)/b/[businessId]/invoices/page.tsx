import type { Metadata } from "next";

import { InvoicesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Invoices" };

export default function Page() {
  return <InvoicesPage />;
}
