import type { Metadata } from "next";

import { ExceptionQueuePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Exceptions" };

export default function Page() {
  return <ExceptionQueuePage />;
}
