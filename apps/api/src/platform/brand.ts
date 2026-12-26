import type { BrandingView } from "@omari/core";

/** Where a public picture is read, under the API's own address. */
export const pictureUrl = (key: null | string): null | string =>
  key ? `/images/${key}` : null;

/** What to read of a business for its own look. */
export const BRAND = {
  contactPhone: true,
  logoKey: true,
  tagline: true,
} as const;

export const toBrand = (business: {
  contactPhone: null | string;
  logoKey: null | string;
  tagline: null | string;
}): BrandingView => ({
  contactPhone: business.contactPhone,
  logoUrl: pictureUrl(business.logoKey),
  tagline: business.tagline,
});
