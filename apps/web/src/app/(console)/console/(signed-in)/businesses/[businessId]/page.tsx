import type { Metadata } from "next";

import { BusinessPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Business" };

export default function Page() {
  return <BusinessPage />;
}
