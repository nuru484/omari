import type { Metadata } from "next";

import { StatementsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Business statement" };

export default function Page() {
  return <StatementsPage />;
}
