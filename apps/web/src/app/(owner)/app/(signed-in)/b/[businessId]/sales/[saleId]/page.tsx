import type { Metadata } from "next";

import { SalePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Sale" };

export default function Page() {
  return <SalePage />;
}
