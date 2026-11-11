import type { Metadata } from "next";

import { ReportPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Report" };

export default function Page() {
  return <ReportPage />;
}
