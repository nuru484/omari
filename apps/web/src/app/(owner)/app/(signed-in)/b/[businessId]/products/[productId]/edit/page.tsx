import type { Metadata } from "next";

import { EditProductPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Change a product" };

export default function Page() {
  return <EditProductPage />;
}
