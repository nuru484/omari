import type { Metadata } from "next";

import { PlanPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Plan and billing" };

export default function Page() {
  return <PlanPage />;
}
