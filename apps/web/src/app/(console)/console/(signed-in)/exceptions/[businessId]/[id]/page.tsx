import type { Metadata } from "next";

import { ExceptionCasePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Exception" };

export default function Page() {
  return <ExceptionCasePage />;
}
