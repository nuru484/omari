import type { Metadata } from "next";

import { PhoneAppPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Phone app" };

export default function Page() {
  return <PhoneAppPage />;
}
