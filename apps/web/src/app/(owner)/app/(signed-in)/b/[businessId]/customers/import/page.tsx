import type { Metadata } from "next";

import { CustomerImportPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Import customers" };

export default function Page() {
  return <CustomerImportPage />;
}
