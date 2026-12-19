import type { Metadata } from "next";

import { FeaturesPage } from "@/components/site/pages";

export const metadata: Metadata = {
  description:
    "Selling, mobile money, stock, customers and credit, staff, branches and reports: everything Omari does for a shop in Ghana.",
  title: "Features",
};

export default function Page() {
  return <FeaturesPage />;
}
