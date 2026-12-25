import { AboutPage } from "@/components/site/pages";
import { readOffers } from "@/lib/offers-api";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/about");

export default async function Page() {
  return <AboutPage offers={await readOffers()} />;
}
