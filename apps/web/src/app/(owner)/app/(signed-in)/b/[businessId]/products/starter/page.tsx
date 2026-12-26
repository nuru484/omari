import type { Metadata } from "next";

import { StarterProductsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Choose from our list" };

export default function Page() {
  return <StarterProductsPage />;
}
