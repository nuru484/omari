import type { Metadata } from "next";

import { StatementPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Business statement" };

export default function Page() {
  return <StatementPage />;
}
