import type { Metadata } from "next";

import { ImportProductsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Import products" };

export default function Page() {
  return <ImportProductsPage />;
}
