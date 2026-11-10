import { z } from "zod";

import { zId, zPhone } from "./schemas";

/**
 * A customer of one business (design 7.17): a name and a phone number,
 * one customer a number. The phone makes the id, so a customer added with
 * no network is the same customer when the server hears of them. Notes,
 * consent and the credit book's depth arrive in Phase 6.
 */
export const zCustomerInput = z.strictObject({
  id: zId,
  name: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(120)),
  phone: zPhone,
});
export type CustomerInput = z.infer<typeof zCustomerInput>;

export const zCustomerFilter = z.strictObject({
  after: zId.optional(),
  /** Part of a name, or of a number. */
  search: z.string().trim().min(1).max(60).optional(),
});

export interface CustomerView {
  id: string;
  name: string;
  /** E.164. */
  phone: string;
}

/**
 * What adding a customer comes to. `mergedInto` is set when the business
 * already had a customer with that number under another id: the two are
 * one, and the id sent now stands for the one already there.
 */
export interface CustomerSaved {
  customer: CustomerView;
  mergedInto: null | string;
}
