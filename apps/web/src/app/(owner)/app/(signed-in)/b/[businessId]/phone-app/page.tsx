import type { Metadata } from "next";

import { PhoneAppPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Features" };

export default function Page() {
  return <PhoneAppPage />;
}
