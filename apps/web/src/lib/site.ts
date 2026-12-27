import type { SiteContact } from "@omari/core";

/* What the public site says about Omari that is not read from the API. */

/**
 * The public origin: canonical links, the sitemap and share cards are all
 * absolute. Vercel names the production domain by itself; `SITE_URL` says
 * otherwise where it must.
 */
export const siteUrl = (
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000")
).replace(/\/+$/, "");

/**
 * How to reach Omari until someone sets it in the console (Settings,
 * Website). Stand-ins: the site stays out of search while it shows them.
 */
export const STAND_IN_CONTACT: SiteContact = {
  address: "Accra, Ghana",
  email: "hello@omari.example",
  hours: "Mon to Sat: 8am to 6pm",
  mapPoint: "5.58, -0.19",
  phone: "+233 00 000 0000",
  whatsapp: "+233000000000",
};

export const site = {
  /**
   * Where the Android app is downloaded, when the deployment names it
   * (`APP_DOWNLOAD_URL`). With none, the site offers no download.
   */
  appDownloadUrl: process.env.APP_DOWNLOAD_URL ?? null,
  /** The app's page in each store, once it has one. */
  appStoreUrl: process.env.APP_STORE_URL ?? null,
  description:
    "Omari is the sales, stock and mobile money app for shops in Ghana. Sell on your phone, with or without internet, and get paid by MTN, Telecel and AT money.",
  name: "Omari",
  nav: [
    { href: "/", label: "Home" },
    { href: "/about", label: "About" },
    { href: "/features", label: "Features" },
    { href: "/pricing", label: "Pricing" },
    { href: "/faq", label: "FAQ" },
    { href: "/contact", label: "Contact" },
    { href: "/app/sign-in", label: "Sign in" },
  ],
  playStoreUrl: process.env.PLAY_STORE_URL ?? null,
  signIn: "/app/sign-in",
  start: "/app/start",
} as const;

/**
 * Every page search engines are told of, with its own words and share card.
 * The sitemap, the page's metadata, its card and the site map page all read
 * this list, so none of them can name a page the others do not.
 */
export const PAGES = {
  "/": {
    card: "Sell, count stock and take mobile money",
    description: site.description,
    priority: 1,
    title: "Omari: sales, stock and mobile money for shops in Ghana",
  },
  "/about": {
    card: "Built just for shops in Ghana",
    description:
      "Who Omari is for, our mission and vision, and what we promise every shop in Ghana that sells with us.",
    priority: 0.7,
    title: "About",
  },
  "/app/start": {
    card: "Open your shop in two minutes",
    description: "Sign up for Omari in two minutes and sell today.",
    priority: 0.8,
    title: "Start free",
  },
  "/contact": {
    card: "Talk to us",
    description:
      "Call, WhatsApp or email Omari: questions before you start, help setting up, or a problem at the counter.",
    priority: 0.6,
    title: "Contact",
  },
  "/faq": {
    card: "What shop owners ask us",
    description:
      "What shop owners ask before starting with Omari: selling with no internet, mobile money, verification, the free trial and staff.",
    priority: 0.7,
    title: "Questions",
  },
  "/features": {
    card: "Everything your shop needs",
    description:
      "Selling, mobile money, stock, customers and credit, staff, branches and reports: everything Omari does for a shop in Ghana.",
    priority: 0.9,
    title: "Features",
  },
  "/pricing": {
    card: "Start free, then choose a plan",
    description:
      "Start Omari free, then pay monthly by mobile money. See the plans and what each includes.",
    priority: 0.9,
    title: "Pricing",
  },
  "/privacy": {
    card: "Privacy notice",
    description:
      "What Omari keeps about shops and their customers, why, for how long, and how to ask for it.",
    priority: 0.3,
    title: "Privacy notice",
  },
  "/site-map": {
    card: "Every page of the site",
    description: "Every page of the Omari site, in one list.",
    priority: 0.2,
    title: "Site map",
  },
  "/terms": {
    card: "Terms",
    description: "The terms a business agrees to when it uses Omari.",
    priority: 0.3,
    title: "Terms",
  },
} as const;

export type SitePath = keyof typeof PAGES;
