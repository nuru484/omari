import type { Metadata } from "next";

import { PlatformReportsPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Reports" };

export default function Page() {
  return <PlatformReportsPage />;
}
