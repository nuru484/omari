import type { Metadata } from "next";

import { readOffers } from "./offers-api";
import { PAGES, site, type SitePath, siteUrl } from "./site";

/** What every public page shares: where the site is, and how it is shown. */
export const siteMetadata: Metadata = {
  applicationName: site.name,
  authors: [{ name: site.name }],
  category: "business",
  creator: site.name,
  formatDetection: { address: false, email: false, telephone: false },
  keywords: [
    "point of sale Ghana",
    "POS app Ghana",
    "shop management app",
    "mobile money for shops",
    "MoMo payments for business",
    "stock and inventory app",
    "credit book app",
    "sell offline",
  ],
  metadataBase: new URL(siteUrl),
  publisher: site.name,
};

/**
 * Kept out of search while the contact details are stand-ins: a shop owner
 * who finds the site must find a number that answers. Setting them in the
 * console lets search engines in.
 */
export const siteRobots = async (): Promise<Metadata["robots"]> =>
  (await readOffers())?.contact
    ? {
        follow: true,
        googleBot: { follow: true, index: true, "max-image-preview": "large" },
        index: true,
      }
    : { follow: true, index: false };

/** One page's own title, words, address and share text. Its card is drawn beside it. */
export function pageMetadata(path: SitePath): Metadata {
  const { description, title } = PAGES[path];
  const full = path === "/" ? title : `${title} · ${site.name}`;
  return {
    ...siteMetadata,
    alternates: { canonical: path },
    description,
    openGraph: {
      description,
      locale: "en_GH",
      siteName: site.name,
      title: full,
      type: "website",
      url: path,
    },
    title: { absolute: full },
    twitter: { card: "summary_large_image", description, title: full },
  };
}
