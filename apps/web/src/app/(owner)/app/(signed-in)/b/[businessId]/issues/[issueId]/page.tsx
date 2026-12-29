import type { Metadata } from "next";

import { PaymentIssuePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Mobile money problem" };

export default function Page() {
  return <PaymentIssuePage />;
}
