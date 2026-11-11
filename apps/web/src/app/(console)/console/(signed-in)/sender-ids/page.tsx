import type { Metadata } from "next";

import { SenderIdQueuePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Sender names" };

export default function Page() {
  return <SenderIdQueuePage />;
}
