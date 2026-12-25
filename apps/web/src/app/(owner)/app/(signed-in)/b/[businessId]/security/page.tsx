import type { Metadata } from "next";

import { SecurityPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Security" };

export default function Page() {
  return <SecurityPage />;
}
