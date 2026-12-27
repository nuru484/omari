import type { PayView } from "@omari/core";

import { opsDb, type Tx } from "../../platform/db";
import { pictureUrl } from "../../platform/brand";
import { setting } from "../../platform/settings";
import { recordCreditPayment } from "../customers";
import { type AttemptStatus, payState } from "./domain/pay-state";

/*
 * A repayment link as the payment machinery meets it (design 7.17, S11):
 * found by its token, read for the page, and paid once. What a member does
 * with links is in `repayment.usecase.ts`.
 */

/** The link a pay token opens, when it opens one: only what scopes the request. */
export async function repaymentByToken(
  payToken: string,
): Promise<{ businessId: string; repaymentId: string } | null> {
  const link = await opsDb.creditRepayment.findUnique({
    select: { businessId: true, id: true },
    where: { payToken },
  });
  return link && { businessId: link.businessId, repaymentId: link.id };
}

/** The last payment tried on a link, if any. */
export const lastAttemptOf = (tx: Tx, repaymentId: string) =>
  tx.paymentAttempt.findFirst({
    orderBy: { initiatedAt: "desc" },
    select: { awaitingCode: true, status: true },
    where: { repaymentId },
  });

/** A link read as a sale is read: open waits, paid is done, cancelled is over. */
export const linkState = (
  link: { expiresAt: Date; status: "CANCELLED" | "OPEN" | "PAID" },
  last: AttemptStatus | null,
  now: Date,
) =>
  payState(
    {
      expiresAt: link.expiresAt,
      status:
        link.status === "OPEN"
          ? "AWAITING_PAYMENT"
          : link.status === "PAID"
            ? "COMPLETED"
            : "CANCELLED",
    },
    last,
    now,
  );

/**
 * A link with where its payment stands, for the payment page: the business
 * and the amount, and nothing of who owes it.
 */
export async function readRepayment(
  tx: Tx,
  repaymentId: string,
  now: Date = new Date(),
): Promise<{ amount: bigint; view: PayView } | null> {
  const link = await tx.creditRepayment.findFirst({
    select: {
      amount: true,
      businessId: true,
      expiresAt: true,
      number: true,
      status: true,
    },
    where: { id: repaymentId },
  });
  if (!link) return null;
  const business = await tx.business.findFirstOrThrow({
    select: { logoKey: true, name: true },
    where: { id: link.businessId },
  });
  const last = await lastAttemptOf(tx, repaymentId);
  return {
    amount: link.amount,
    view: {
      amount: link.amount.toString(),
      business: business.name,
      logoUrl: pictureUrl(business.logoKey),
      items: [],
      ...(last?.awaitingCode ? { needsCode: true as const } : {}),
      number: link.number,
      paused: (await setting("pay.provider_paused")) === 1,
      purpose: "CREDIT_REPAYMENT",
      receiptPath: null,
      saleTotal: link.amount.toString(),
      state: linkState(link, last?.status ?? null, now),
    },
  };
}

/**
 * Marks a link paid and writes the payment into the customer's credit
 * book, once (INV-5), in the caller's transaction. Returns false, changing
 * nothing, when the link is not open any more: it was paid already, or
 * replaced or cancelled, and money that still arrives for it is for a
 * person to look at.
 *
 * A link past its date starts no new payment, but one started in time and
 * confirmed after it is still what the customer owed, and is taken.
 */
export async function completeRepayment(
  tx: Tx,
  repaymentId: string,
  now: Date,
): Promise<boolean> {
  const claimed = await tx.creditRepayment.updateMany({
    data: { paidAt: now, status: "PAID" },
    where: { id: repaymentId, status: "OPEN" },
  });
  if (claimed.count === 0) return false;
  const link = await tx.creditRepayment.findFirstOrThrow({
    select: {
      amount: true,
      businessId: true,
      customerId: true,
      invoiceId: true,
    },
    where: { id: repaymentId },
  });
  return recordCreditPayment(tx, {
    amount: link.amount,
    businessId: link.businessId,
    customerId: link.customerId,
    ...(link.invoiceId ? { invoiceId: link.invoiceId } : {}),
    occurredAt: now,
    repaymentId,
  });
}
