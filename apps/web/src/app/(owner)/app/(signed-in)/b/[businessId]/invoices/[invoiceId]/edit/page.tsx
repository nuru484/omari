import type { Metadata } from "next";

import { EditInvoicePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Edit the draft" };

export default function Page() {
  return <EditInvoicePage />;
}
