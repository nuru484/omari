import type { Metadata } from "next";

import { BranchesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Branches" };

export default function Page() {
  return <BranchesPage />;
}
