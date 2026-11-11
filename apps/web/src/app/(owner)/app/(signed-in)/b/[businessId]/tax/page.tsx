import type { Metadata } from "next";

import { TaxPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Tax" };

export default function Page() {
  return <TaxPage />;
}
