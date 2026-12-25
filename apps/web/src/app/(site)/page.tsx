import { Home } from "@/components/site/home";
import { readOffers } from "@/lib/offers-api";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/");

export default async function HomePage() {
  return <Home offers={await readOffers()} />;
}
