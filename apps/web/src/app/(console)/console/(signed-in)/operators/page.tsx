import type { Metadata } from "next";

import { OperatorsPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Operators" };

export default function Page() {
  return <OperatorsPage />;
}
