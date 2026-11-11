import type { Metadata } from "next";

import { StocktakePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Stocktake" };

export default function Page() {
  return <StocktakePage />;
}
