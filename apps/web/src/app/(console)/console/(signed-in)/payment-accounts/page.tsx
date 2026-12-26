import type { Metadata } from "next";

import { CollectionPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Payment accounts" };

export default function Page() {
  return <CollectionPage />;
}
