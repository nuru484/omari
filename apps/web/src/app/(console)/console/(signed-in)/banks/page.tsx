import type { Metadata } from "next";

import { BanksPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Banks" };

export default function Page() {
  return <BanksPage />;
}
