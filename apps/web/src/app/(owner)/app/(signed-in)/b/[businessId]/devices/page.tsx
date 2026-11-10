import type { Metadata } from "next";

import { DevicesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Phones" };

export default function Page() {
  return <DevicesPage />;
}
