import type { Metadata } from "next";

import { ExpensesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Expenses" };

export default function Page() {
  return <ExpensesPage />;
}
