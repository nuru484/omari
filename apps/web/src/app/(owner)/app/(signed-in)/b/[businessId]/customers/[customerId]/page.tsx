import type { Metadata } from "next";

import { CustomerPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Customer" };

export default function Page() {
  return <CustomerPage />;
}
