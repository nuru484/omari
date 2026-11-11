import type { Metadata } from "next";

import { SmsPacksPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "SMS packs" };

export default function Page() {
  return <SmsPacksPage />;
}
