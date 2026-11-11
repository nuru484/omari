import { z } from "zod";

import type { ConsentView } from "./consent";
import type { SaleStatus } from "./sale-rules";

import { zId, zPhone } from "./schemas";

/**
 * A customer of one business (design 7.17): a name and a phone number,
 * one customer a number. The phone makes the id, so a customer added with
 * no network is the same customer when the server hears of them.
 */
export const zCustomerInput = z.strictObject({
  /**
   * Set when the customer agreed to messages as they were added, with the
   * version of the wording they were shown (design 7.18). Left out, nothing
   * is recorded: nobody is opted in by being added.
   */
  consent: z
    .strictObject({ wordingVersion: z.number().int().positive() })
    .optional(),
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
  /** Only customers who agree to messages. */
  messages: z.literal("1").optional(),
  /** Only customers who owe something. */
  owing: z.literal("1").optional(),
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

/** A customer in the list: with what they owe, in pesewas. */
export interface CustomerRow extends CustomerView {
  /** What they owe; below nothing when the shop owes them. */
  balance: string;
}

const zName = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1).max(120));

/** A customer's name or number put right. */
export const zCustomerEdit = z.strictObject({ name: zName, phone: zPhone });
export type CustomerEdit = z.infer<typeof zCustomerEdit>;

/** Something written down about a customer. `id` is made once a form, so saving twice writes once. */
export const zCustomerNote = z.strictObject({
  id: zId,
  text: z
    .string()
    .transform((text) => text.replace(/[ \t]+/g, " ").trim())
    .pipe(z.string().min(1).max(500)),
});
export type CustomerNote = z.infer<typeof zCustomerNote>;

export interface CustomerNoteView {
  at: string;
  by: null | string;
  id: string;
  text: string;
}

/** A sale to a customer, in their record. */
export interface CustomerPurchase {
  id: string;
  number: string;
  occurredAt: string;
  status: SaleStatus;
  /** Pesewas. */
  total: string;
}

/** A customer, whole (design 7.17). */
export interface CustomerRecord extends CustomerRow {
  /** They asked to be forgotten: no name, no number, only the money that moved. */
  anonymised: boolean;
  /** Whether they agree to marketing messages, and how that came about. */
  consent: ConsentView;
  createdAt: string;
  /** Newest first, the latest 20. */
  notes: CustomerNoteView[];
  /** Newest first, the latest 20, at the branches the reader works at. */
  purchases: CustomerPurchase[];
  /** How many completed sales they have had, at those branches. */
  sales: number;
  /** What those sales came to, in pesewas. */
  spent: string;
}

/**
 * A sheet of customers is sent as text: a name and a number a row. To bring
 * it in, `attested` carries the owner's word that these customers agreed to
 * be on the shop's list; the sheet is not taken without it.
 */
export const zCustomerImport = z.strictObject({
  attested: z.literal("1").optional(),
});

/** What a sheet of customers would do, or did. */
export interface CustomerImportPlan {
  /** Added, when it was committed. */
  added?: number;
  /** Rows whose number the business already has: left as they are. */
  existing: number;
  /** Rows that cannot be used, by their line in the sheet. The first 100. */
  problems: { line: number; message: string }[];
  /** Rows that would be added. */
  valid: number;
}

/** The most rows one sheet may hold. */
export const MAX_CUSTOMER_ROWS = 5000;

/** Why a customer is forgotten: who asked, in a few words. */
export const zCustomerErase = z.strictObject({
  reason: z.string().trim().min(3).max(300),
});

/** What a forgotten customer is called wherever their record still shows. */
export const FORGOTTEN_CUSTOMER = "Customer removed";
