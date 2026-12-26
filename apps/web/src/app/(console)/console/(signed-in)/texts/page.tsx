import type { Metadata } from "next";

import { SmsUsagePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Text messages" };

export default function Page() {
  return <SmsUsagePage />;
}
