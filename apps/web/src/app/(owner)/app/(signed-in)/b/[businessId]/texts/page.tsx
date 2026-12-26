import type { Metadata } from "next";

import { TextsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "SMS balance" };

export default function Page() {
  return <TextsPage />;
}
