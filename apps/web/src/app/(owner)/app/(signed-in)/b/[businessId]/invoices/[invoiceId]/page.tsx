import type { Metadata } from "next";

import { InvoicePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Invoice" };

export default function Page() {
  return <InvoicePage />;
}
