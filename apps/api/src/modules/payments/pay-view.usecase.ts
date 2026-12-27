import {
  AppError,
  type PayView,
  type SalePaymentView,
  type UssdDial,
} from "@omari/core";

import { env } from "../../platform/config";
import { type Tx, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import { type PayableSale, payableSale, saleByPayToken } from "../sales";
import { payState } from "./domain/pay-state";
import { chargeByToken, readCharge } from "./platform-charge";
import { readRepayment, repaymentByToken } from "./repayment-link";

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
    select: { awaitingCode: true, id: true, status: true },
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
      logoUrl: sale.logoUrl,
      items: sale.lines.map((line) => ({
        count: line.count.toString(),
        lineTotal: line.lineTotal.toString(),
        name: line.name,
      })),
      ...(last?.awaitingCode ? { needsCode: true as const } : {}),
      number: sale.number,
      paused: (await setting("pay.provider_paused")) === 1,
      purpose: "SALE",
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

/**
 * What a pay token opens: a sale waiting to be paid, a link for what a
 * customer owes, or something the business itself pays Omari for.
 */
export type PayTarget =
  | { businessId: string; platformChargeId: string }
  | { businessId: string; repaymentId: string }
  | { businessId: string; saleId: string };

/**
 * Finds what a pay token opens. The business is not known until the token
 * is read, so these narrow lookups run as omari_ops and return only what
 * scopes the request (design 3.6).
 */
export async function scopeOfToken(payToken: string): Promise<PayTarget> {
  const sale = await saleByPayToken(payToken);
  if (sale) return sale;
  const repayment = await repaymentByToken(payToken);
  if (repayment) return repayment;
  const charge = await chargeByToken(payToken);
  if (!charge) throw new AppError("NOT_FOUND", "unknown pay token");
  return charge;
}

/** What is to be paid, whichever it is, with where its payment stands. */
export interface Payable {
  amount: bigint;
  business: string;
  number: string;
  platformChargeId: null | string;
  repaymentId: null | string;
  saleId: null | string;
  tenderId: null | string;
  view: PayView;
}

export async function readPayable(
  tx: Tx,
  target: PayTarget,
  now: Date = new Date(),
): Promise<null | Payable> {
  if ("repaymentId" in target) {
    const found = await readRepayment(tx, target.repaymentId, now);
    return (
      found && {
        amount: found.amount,
        business: found.view.business,
        number: found.view.number,
        platformChargeId: null,
        repaymentId: target.repaymentId,
        saleId: null,
        tenderId: null,
        view: found.view,
      }
    );
  }
  if ("platformChargeId" in target) {
    const found = await readCharge(tx, target.platformChargeId, now);
    return (
      found && {
        amount: found.amount,
        business: found.view.business,
        number: found.view.number,
        platformChargeId: target.platformChargeId,
        repaymentId: null,
        saleId: null,
        tenderId: null,
        view: found.view,
      }
    );
  }
  const payment = await readPayment(tx, target.saleId, now);
  return (
    payment && {
      amount: payment.sale.tender.amount,
      business: payment.sale.business,
      number: payment.view.number,
      platformChargeId: null,
      repaymentId: null,
      saleId: target.saleId,
      tenderId: payment.sale.tender.id,
      view: payment.view,
    }
  );
}

/** What the payment page shows for a token. */
export async function viewByToken(payToken: string): Promise<PayView> {
  const target = await scopeOfToken(payToken);
  const payable = await withTenant(target.businessId, (tx) =>
    readPayable(tx, target),
  );
  if (!payable) throw new AppError("NOT_FOUND", "nothing to pay");
  return payable.view;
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
  { branchId, businessId }: { branchId: string; businessId: string },
  saleId: string,
): Promise<SalePaymentView> {
  const found = await withTenant(businessId, async (tx) => {
    const here = await tx.sale.count({
      where: { branchId, businessId, id: saleId },
    });
    if (here === 0) throw new AppError("NOT_FOUND", `sale ${saleId}`);
    return {
      payment: await readPayment(tx, saleId),
      ussd: await dialOf(tx, businessId),
    };
  });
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
