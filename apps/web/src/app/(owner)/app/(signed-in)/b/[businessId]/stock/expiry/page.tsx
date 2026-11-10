import type { Metadata } from "next";

import { ExpiryPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Expiry" };

export default function Page() {
  return <ExpiryPage />;
}
