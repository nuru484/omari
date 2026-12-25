import { FaqJsonLd } from "@/components/site/json-ld";
import { FaqPage } from "@/components/site/pages";
import { readOffers } from "@/lib/offers-api";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/faq");

export default async function Page() {
  const offers = await readOffers();
  return (
    <>
      <FaqPage offers={offers} />
      <FaqJsonLd offers={offers} />
    </>
  );
}
