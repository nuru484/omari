import type { Metadata } from "next";

import { SupplierPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Supplier" };

export default function Page() {
  return <SupplierPage />;
}
