import type { Metadata } from "next";

import { PaymentIssuePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Payment issue" };

export default function Page() {
  return <PaymentIssuePage />;
}
