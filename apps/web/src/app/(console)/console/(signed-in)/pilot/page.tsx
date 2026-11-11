import type { Metadata } from "next";

import { PilotMeasuresPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Pilot measures" };

export default function Page() {
  return <PilotMeasuresPage />;
}
