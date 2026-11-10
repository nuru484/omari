import type { Metadata } from "next";

import { CasePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Application" };

export default function Page() {
  return <CasePage />;
}
