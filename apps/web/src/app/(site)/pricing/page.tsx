import type { Metadata } from "next";

import { PricingPage } from "@/components/site/pages";
import { readOffers } from "@/lib/offers-api";

export const metadata: Metadata = {
  description:
    "Start Omari free, then pay monthly by mobile money. See the plans and what each includes.",
  title: "Pricing",
};

export default async function Page() {
  return <PricingPage offers={await readOffers()} />;
}
