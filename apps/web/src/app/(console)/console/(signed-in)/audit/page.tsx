import type { Metadata } from "next";

import { AuditPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Audit" };

export default function Page() {
  return <AuditPage />;
}
