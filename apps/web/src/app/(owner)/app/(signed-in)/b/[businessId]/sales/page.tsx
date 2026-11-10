import type { Metadata } from "next";

import { SalesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Sales" };

export default function Page() {
  return <SalesPage />;
}
