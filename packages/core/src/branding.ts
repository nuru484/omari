import { z } from "zod";

import { zPhone } from "./schemas";

/** What makes a business's receipts and pages its own. */
export interface BrandingView {
  /** The number customers call, E.164. */
  contactPhone: null | string;
  /** Under the API's own address, such as "/images/...". */
  logoUrl: null | string;
  /** A few words under its name. */
  tagline: null | string;
}

export const zBranding = z.strictObject({
  contactPhone: zPhone.nullable(),
  tagline: z.string().trim().min(2).max(80).nullable(),
});
export type BrandingInput = z.output<typeof zBranding>;
