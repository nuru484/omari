import type { Metadata } from "next";

import { RevenuePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Revenue" };

export default function Page() {
  return <RevenuePage />;
}
