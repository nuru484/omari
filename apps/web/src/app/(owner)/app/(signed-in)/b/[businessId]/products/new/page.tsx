import type { Metadata } from "next";

import { NewProductPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Add a product" };

export default function Page() {
  return <NewProductPage />;
}
