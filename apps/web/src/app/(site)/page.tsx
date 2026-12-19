import { Home } from "@/components/site/home";
import { readOffers } from "@/lib/offers-api";

export default async function HomePage() {
  return <Home offers={await readOffers()} />;
}
