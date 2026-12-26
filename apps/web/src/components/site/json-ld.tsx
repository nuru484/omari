import type { SiteContact, SiteOffers } from "@omari/core";

import { PAGES, site, type SitePath, siteUrl } from "@/lib/site";

import { questions } from "./faq";
import { FEATURES } from "./features-data";

/*
 * What the pages say, written for search engines as well (schema.org). Only
 * what is on the page and true: contact details join once they are real.
 */

const ORGANIZATION = `${siteUrl}/#organization`;
const SOFTWARE = `${siteUrl}/#software`;

function JsonLd({ data }: { data: object }) {
  // Written by us, never from what someone typed; the escape keeps a "<" in
  // an answer from ending the element early.
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}

export function siteGraph(contact: null | SiteContact) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@id": ORGANIZATION,
        "@type": "Organization",
        areaServed: { "@type": "Country", name: "Ghana" },
        ...(contact
          ? {
              contactPoint: {
                "@type": "ContactPoint",
                contactType: "customer support",
                email: contact.email,
                telephone: contact.phone,
              },
            }
          : {}),
        logo: `${siteUrl}/icons/icon-512.png`,
        name: site.name,
        url: siteUrl,
      },
      {
        "@id": `${siteUrl}/#website`,
        "@type": "WebSite",
        description: site.description,
        inLanguage: "en-GH",
        name: site.name,
        publisher: { "@id": ORGANIZATION },
        url: siteUrl,
      },
      {
        "@id": SOFTWARE,
        "@type": "SoftwareApplication",
        applicationCategory: "BusinessApplication",
        description: site.description,
        featureList: FEATURES.map(({ lead, title }) => `${title}: ${lead}`),
        name: site.name,
        operatingSystem: "Android, Web",
        provider: { "@id": ORGANIZATION },
        url: siteUrl,
      },
    ],
  };
}

export function faqGraph(offers: null | SiteOffers) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: questions(offers).map(({ answer, question }) => ({
      "@type": "Question",
      acceptedAnswer: { "@type": "Answer", text: answer },
      name: question,
    })),
  };
}

/** The plans' prices as the console has them, one offer a plan. */
export function pricingGraph(offers: SiteOffers) {
  return {
    "@context": "https://schema.org",
    "@id": SOFTWARE,
    "@type": "SoftwareApplication",
    applicationCategory: "BusinessApplication",
    name: site.name,
    offers: offers.plans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      price: (Number(plan.price) / 100).toFixed(2),
      priceCurrency: "GHS",
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        billingDuration: "P1M",
        price: (Number(plan.price) / 100).toFixed(2),
        priceCurrency: "GHS",
      },
      url: `${siteUrl}/pricing`,
    })),
    operatingSystem: "Android, Web",
  };
}

export function trailGraph(path: SitePath) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", item: siteUrl, name: "Home", position: 1 },
      {
        "@type": "ListItem",
        item: `${siteUrl}${path}`,
        name: PAGES[path].title,
        position: 2,
      },
    ],
  };
}

export const SiteJsonLd = ({ contact }: { contact: null | SiteContact }) => (
  <JsonLd data={siteGraph(contact)} />
);
export const FaqJsonLd = ({ offers }: { offers: null | SiteOffers }) => (
  <JsonLd data={faqGraph(offers)} />
);
export const PricingJsonLd = ({ offers }: { offers: null | SiteOffers }) =>
  offers && offers.plans.length > 0 ? (
    <JsonLd data={pricingGraph(offers)} />
  ) : null;
export const TrailJsonLd = ({ path }: { path: SitePath }) => (
  <JsonLd data={trailGraph(path)} />
);
