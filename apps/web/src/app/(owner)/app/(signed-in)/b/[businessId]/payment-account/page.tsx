import type { Metadata } from "next";

import { PaymentAccountPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Payment account" };

export default function Page() {
  return <PaymentAccountPage />;
}
