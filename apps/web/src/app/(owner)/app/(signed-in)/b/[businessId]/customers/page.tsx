import type { Metadata } from "next";

import { CustomersPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Customers" };

export default function Page() {
  return <CustomersPage />;
}
