import { z } from "zod";

import { zPhone } from "./schemas";

/** The mobile money networks a customer can pay from. */
export const PAYER_NETWORKS = ["MTN", "TELECEL", "AT"] as const;
export type PayerNetwork = (typeof PAYER_NETWORKS)[number];

/** What the customer gives the payment page to start a payment. */
export const zPayStart = z.strictObject({
  msisdn: zPhone,
  network: z.enum(PAYER_NETWORKS),
});

/**
 * Where a sale's payment stands, as the payment page shows it. WAITING
 * covers every case where money may be moving: the page never offers
 * another try while one could still succeed (INV-6).
 */
export type PayState = "PAYABLE" | "WAITING" | "PAID" | "FAILED" | "EXPIRED";

/** All the payment page may know of a sale: no lines, no customer, no ids. */
export interface PayView {
  /** Pesewas, as a string of digits. */
  amount: string;
  business: string;
  number: string;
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
}
