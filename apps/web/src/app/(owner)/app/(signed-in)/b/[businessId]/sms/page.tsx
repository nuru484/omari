import type { Metadata } from "next";

import { SmsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Text messages" };

export default function Page() {
  return <SmsPage />;
}
