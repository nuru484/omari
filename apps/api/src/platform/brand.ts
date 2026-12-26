import type { BrandingView } from "@omari/core";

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
  logoUrl: business.logoKey ? `/images/${business.logoKey}` : null,
  tagline: business.tagline,
});
