import type { Metadata } from "next";

import { AuditPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Audit trail" };

export default function Page() {
  return <AuditPage />;
}
