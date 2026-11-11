import type { Metadata } from "next";

import { MessagePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Message" };

export default function Page() {
  return <MessagePage />;
}
