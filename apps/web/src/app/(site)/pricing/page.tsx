import { PricingJsonLd } from "@/components/site/json-ld";
import { PricingPage } from "@/components/site/pages";
import { readOffers } from "@/lib/offers-api";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/pricing");

export default async function Page() {
  const offers = await readOffers();
  return (
    <>
      <PricingPage offers={offers} />
      <PricingJsonLd offers={offers} />
    </>
  );
}
