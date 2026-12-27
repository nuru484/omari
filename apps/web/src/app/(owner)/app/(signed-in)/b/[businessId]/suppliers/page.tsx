import type { Metadata } from "next";

import { SuppliersPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Suppliers" };

export default function Page() {
  return <SuppliersPage />;
}
