import type { Metadata } from "next";

import { StalePhonesPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Phones not synced" };

export default function Page() {
  return <StalePhonesPage />;
}
