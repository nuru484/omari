import type { Metadata } from "next";

import { MovementsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Stock movements" };

export default function Page() {
  return <MovementsPage />;
}
