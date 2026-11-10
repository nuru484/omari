import type { Metadata } from "next";

import { StaffPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Staff" };

export default function Page() {
  return <StaffPage />;
}
