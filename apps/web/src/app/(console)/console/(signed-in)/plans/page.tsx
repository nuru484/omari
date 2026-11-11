import type { Metadata } from "next";

import { PlansPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Plans" };

export default function Page() {
  return <PlansPage />;
}
