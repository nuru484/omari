import type { Metadata } from "next";

import { PaymentIssuesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Needs attention" };

export default function Page() {
  return <PaymentIssuesPage />;
}
