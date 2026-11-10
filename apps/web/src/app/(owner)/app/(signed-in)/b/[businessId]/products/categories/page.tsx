import type { Metadata } from "next";

import { CategoriesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Categories" };

export default function Page() {
  return <CategoriesPage />;
}
