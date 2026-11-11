import type { Metadata } from "next";

import { ReportsHubPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Reports" };

export default function Page() {
  return <ReportsHubPage />;
}
