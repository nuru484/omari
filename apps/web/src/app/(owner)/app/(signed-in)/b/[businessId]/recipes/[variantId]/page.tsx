import type { Metadata } from "next";

import { RecipePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Recipe" };

export default function Page() {
  return <RecipePage />;
}
