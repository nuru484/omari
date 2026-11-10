import type { Metadata } from "next";

import { BusinessesPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Businesses" };

export default function Page() {
  return <BusinessesPage />;
}
