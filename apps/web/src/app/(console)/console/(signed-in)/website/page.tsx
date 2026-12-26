import type { Metadata } from "next";

import { WebsitePage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Website" };

export default function Page() {
  return <WebsitePage />;
}
