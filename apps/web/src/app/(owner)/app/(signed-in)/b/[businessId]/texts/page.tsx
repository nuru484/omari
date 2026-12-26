import type { Metadata } from "next";

import { TextsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Buy texts" };

export default function Page() {
  return <TextsPage />;
}
