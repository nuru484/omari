import { z } from "zod";

import { zMoney, zPhone } from "./schemas";

/** The mobile money networks a customer can pay from. */
export const PAYER_NETWORKS = ["MTN", "TELECEL", "AT"] as const;
export type PayerNetwork = (typeof PAYER_NETWORKS)[number];

/** What the customer gives the payment page to start a payment. */
export const zPayStart = z.strictObject({
  msisdn: zPhone,
  network: z.enum(PAYER_NETWORKS),
  /**
   * The customer ticked the box to hear from this business by SMS. Never
   * ticked for them (design 7.18).
   */
  optIn: z.boolean().optional(),
});

/**
 * What a customer gives a shop's own QR page: the amount they are paying,
 * and the wallet it comes from (design 7.13).
 */
export const zShopPay = z.strictObject({
  amount: zMoney,
  msisdn: zPhone,
  network: z.enum(PAYER_NETWORKS),
  optIn: z.boolean().optional(),
});

/** All a shop's QR page may know of the shop. Amounts in pesewas. */
export interface ShopPayView {
  branch: string;
  business: string;
  maxAmount: string;
  minAmount: string;
}

/**
 * How a customer with no smartphone pays the business: the code to dial,
 * and the shop code to type. Absent where no USSD code is in service.
 */
export interface UssdDial {
  /** Such as *920*77#. */
  dial: string;
  /** The business's seven digits. */
  shopCode: string;
}

/** A branch's own QR, as its staff see it. */
export interface PayCodeView {
  branchId: string;
  branchName: string;
  /** The business, as the sticker names it. */
  businessName: string;
  ussd: null | UssdDial;
  /** The path its QR opens on the web: /shop/<token>. */
  path: string;
  /** Printed small on the sticker, to tell which one is on the wall. */
  serial: string;
  since: string;
}

/**
 * Where a sale's payment stands, as the payment page shows it. WAITING
 * covers every case where money may be moving: the page never offers
 * another try while one could still succeed (INV-6).
 */
export type PayState = "PAYABLE" | "WAITING" | "PAID" | "FAILED" | "EXPIRED";

/** All the payment page may know of a sale: no lines, no customer, no ids. */
export interface PayView {
  /** Pesewas to pay here, as a string of digits. */
  amount: string;
  business: string;
  /** What is being bought, as the cashier rang it up. Empty for an amount alone. */
  items: { count: string; lineTotal: string; name: string }[];
  number: string;
  /** Once paid: the path of the sale's receipt. */
  receiptPath: null | string;
  /** The whole sale in pesewas, when some of it was paid another way. */
  saleTotal: string;
  state: PayState;
}

/**
 * What the cashier's phone shows while a sale waits to be paid: the page's
 * view, and what only staff may know.
 */
export interface SalePaymentView extends PayView {
  /**
   * Money already in the cashier's hand for a sale that was not paid in
   * time or was cancelled: it goes back to the customer.
   */
  giveBack: { amount: string; method: "CASH" | "CREDIT" | "EXTERNAL" }[];
  /** When the sale stops waiting. Null once it no longer waits. */
  expiresAt: null | string;
  /** Six digits the customer can pay the sale by. */
  saleCode: null | string;
  ussd: null | UssdDial;
}
