import type { Metadata } from "next";

import { HelpPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Help" };

export default function Page() {
  return <HelpPage />;
}
