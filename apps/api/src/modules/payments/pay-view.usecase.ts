import {
  AppError,
  type PayView,
  type SalePaymentView,
  type UssdDial,
} from "@omari/core";

import { env } from "../../platform/config";
import { type Tx, withTenant } from "../../platform/db";
import { type PayableSale, payableSale, saleByPayToken } from "../sales";
import { payState } from "./domain/pay-state";

/** A sale that takes a digital payment, with where its payment stands. */
export async function readPayment(
  tx: Tx,
  saleId: string,
  now: Date = new Date(),
): Promise<{ sale: PayableSale; view: PayView } | null> {
  const sale = await payableSale(tx, saleId);
  if (!sale) return null;
  const last = await tx.paymentAttempt.findFirst({
    orderBy: { initiatedAt: "desc" },
    select: { id: true, status: true },
    where: { tenderId: sale.tender.id },
  });
  // Money that came for a sale that could not complete, and has since
  // gone back to the customer, is no longer on its way anywhere: the sale
  // simply was not paid.
  const givenBack =
    last?.status === "SUCCEEDED" &&
    sale.status !== "COMPLETED" &&
    (await tx.paymentRefund.count({ where: { attemptId: last.id } })) > 0;
  return {
    sale,
    view: {
      amount: sale.tender.amount.toString(),
      business: sale.business,
      items: sale.lines.map((line) => ({
        count: line.count.toString(),
        lineTotal: line.lineTotal.toString(),
        name: line.name,
      })),
      number: sale.number,
      // A paid sale's page leads to its receipt (design 7.13).
      receiptPath:
        sale.status === "COMPLETED" && sale.receiptToken
          ? `/r/${sale.receiptToken}`
          : null,
      saleTotal: sale.total.toString(),
      state: payState(sale, givenBack ? "FAILED" : (last?.status ?? null), now),
    },
  };
}

/** The business and sale a pay token opens, or not found: a guess learns nothing. */
export async function scopeOfToken(payToken: string) {
  const scope = await saleByPayToken(payToken);
  if (!scope) throw new AppError("NOT_FOUND", "unknown pay token");
  return scope;
}

/** What the payment page shows for a token. */
export async function viewByToken(payToken: string): Promise<PayView> {
  const { businessId, saleId } = await scopeOfToken(payToken);
  const payment = await withTenant(businessId, (tx) => readPayment(tx, saleId));
  if (!payment) throw new AppError("NOT_FOUND", "sale takes no payment");
  return payment.view;
}

/**
 * What the cashier's phone shows while it waits: the page's view, the
 * sale's code and when it stops waiting, and what to hand back when it was
 * not paid. Scoped to the phone's business.
 */
/** How the business is paid by USSD, when a code is in service. */
export async function dialOf(
  tx: Tx,
  businessId: string,
): Promise<null | UssdDial> {
  if (!env.USSD_DIAL_CODE) return null;
  const business = await tx.business.findFirstOrThrow({
    select: { merchantCode: true },
    where: { id: businessId },
  });
  return { dial: env.USSD_DIAL_CODE, shopCode: business.merchantCode };
}

export async function viewForBusiness(
  businessId: string,
  saleId: string,
): Promise<SalePaymentView> {
  const found = await withTenant(businessId, async (tx) => ({
    payment: await readPayment(tx, saleId),
    ussd: await dialOf(tx, businessId),
  }));
  const { payment, ussd } = found;
  if (!payment) throw new AppError("NOT_FOUND", `sale ${saleId}`);
  const { sale, view } = payment;
  return {
    ...view,
    expiresAt:
      sale.status === "AWAITING_PAYMENT"
        ? (sale.expiresAt?.toISOString() ?? null)
        : null,
    giveBack: sale.giveBack.map((tender) => ({
      amount: tender.amount.toString(),
      method: tender.method,
    })),
    saleCode: sale.saleCode,
    ussd,
  };
}
