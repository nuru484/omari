import type { Metadata } from "next";

import { QueuePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Verification" };

export default function Page() {
  return <QueuePage />;
}
