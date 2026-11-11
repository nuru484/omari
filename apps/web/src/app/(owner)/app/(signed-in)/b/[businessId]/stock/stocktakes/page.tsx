import type { Metadata } from "next";

import { StocktakesPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Stocktakes" };

export default function Page() {
  return <StocktakesPage />;
}
