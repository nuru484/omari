import type { Metadata } from "next";

import { ProductsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Products" };

export default function Page() {
  return <ProductsPage />;
}
