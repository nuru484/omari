import type { Metadata } from "next";

import { ProductPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Product" };

export default function Page() {
  return <ProductPage />;
}
