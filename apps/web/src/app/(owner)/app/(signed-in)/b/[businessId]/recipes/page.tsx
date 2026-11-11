import type { Metadata } from "next";

import { RecipesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Recipes" };

export default function Page() {
  return <RecipesPage />;
}
