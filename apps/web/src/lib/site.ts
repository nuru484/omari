/*
 * What the public site says about Omari that is not read from the API.
 *
 * PLACEHOLDERS (owner, 19 December 2026): every value under `contact` is a
 * stand-in until the client gives the real ones. This is the only place
 * they live; the contact page marks them while `placeholder` is true.
 */
export const site = {
  /**
   * Where the Android app is downloaded, when the deployment names it
   * (`APP_DOWNLOAD_URL`). With none, the site offers no download.
   */
  appDownloadUrl: process.env.APP_DOWNLOAD_URL ?? null,
  contact: {
    address: "Accra, Ghana",
    email: "hello@omari.example",
    hours: "Monday to Saturday, 8am to 6pm",
    phone: "+233 00 000 0000",
    placeholder: true as boolean,
    /** Digits only, as wa.me takes them. */
    whatsapp: "233000000000",
  },
  description:
    "Omari is the sales, stock and mobile money app for shops in Ghana. Sell on your phone, with or without internet, and get paid by MTN, Telecel and AT money.",
  name: "Omari",
  nav: [
    { href: "/features", label: "Features" },
    { href: "/pricing", label: "Pricing" },
    { href: "/contact", label: "Contact" },
  ],
  signIn: "/app/sign-in",
  start: "/app/start",
} as const;
