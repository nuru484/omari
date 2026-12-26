import { CONSENT_WORDING, newId } from "@omari/core";

import type {
  PaymentExceptionKind,
  Prisma,
} from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { type Tx } from "../../platform/db";
import { alert } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";
import { customerFromPayer, recordConsent } from "../customers";
import { completeDigitalSale } from "../sales";
import { decide, type Signal } from "./domain/attempt-machine";
import { completeCharge } from "./platform-charge";
import { completeRepayment } from "./repayment-link";
import type { AttemptStatus } from "./domain/pay-state";

type ExceptionKind = "AMOUNT_MISMATCH" | "DUPLICATE_PAYMENT" | "LATE_SUCCESS";

/** What the provider said beyond the signal itself, when it said. */
export interface Reported {
  feeMinor: bigint | null;
  providerReference: null | string;
}

/**
 * Keeps something about a payment for a person to put right (INV-12,
 * INV-13, design 7.15). Raised once: once an attempt and kind, or, where
 * no attempt of ours is involved, once a kind and the provider's own
 * reference in `detail.reference`. Returns whether it was raised now.
 */
export async function raiseException(
  tx: Tx,
  found: {
    attemptId: null | string;
    businessId: string;
    detail: Prisma.InputJsonObject;
    kind: PaymentExceptionKind;
    saleId: null | string;
  },
): Promise<boolean> {
  const { attemptId, businessId, kind } = found;
  const reference = found.detail.reference;
  if (!attemptId && typeof reference !== "string")
    throw new Error("an exception with no attempt needs detail.reference");
  const already = await tx.paymentException.count({
    where: attemptId
      ? { attemptId, businessId, kind }
      : {
          attemptId: null,
          businessId,
          detail: { equals: reference as string, path: ["reference"] },
          kind,
        },
  });
  if (already > 0) return false;
  const id = newId();
  await tx.paymentException.create({
    data: {
      attemptId,
      businessId,
      detail: found.detail,
      id,
      kind,
      saleId: found.saleId,
    },
  });
  await writeAudit(tx, {
    action: "payment.exception_raised",
    actor: { id: null, type: "SYSTEM" },
    after: { kind, ...found.detail },
    realm: "SYSTEM",
    resource: { id, type: "payment_exception" },
  });
  await appendEvent(tx, {
    aggregateId: id,
    aggregateType: "payment_exception",
    payload: { attemptId, businessId, exceptionId: id, kind },
    type: "payment.exception_raised",
  });
  alert("payment exception raised", { attemptId, businessId, kind });
  return true;
}

/**
 * Applies one thing learned about an attempt, inside the caller's
 * transaction: from a provider's signed event, from asking the provider,
 * or from the clock. The attempt's row is locked first, so two signals for
 * one attempt wait for each other, and the pure table in
 * `domain/attempt-machine.ts` decides what the signal does.
 *
 * This is the only place an attempt's status changes after it is made, and
 * so the only place that can mark one succeeded (INV-7).
 *
 * Returns null when nothing is left for a person, or the kind of exception
 * that was raised: a wrong amount never completes a sale (INV-12), and
 * money for a sale that can no longer be completed is never completed by
 * itself and never dropped (INV-13).
 */
export async function applySignal(
  tx: Tx,
  attemptId: string,
  signal: Signal,
  via: "EVENT" | "RECONCILIATION" | "STATUS_QUERY",
  reported: Reported = { feeMinor: null, providerReference: null },
  now: Date = new Date(),
): Promise<ExceptionKind | null> {
  const [attempt] = await tx.$queryRaw<
    {
      amount: bigint;
      business_id: string;
      channel: "LINK" | "QR_DYNAMIC" | "QR_STATIC" | "USSD";
      marketing_opt_in: boolean;
      payer_msisdn: string;
      /** For what the business pays Omari itself. */
      platform_charge_id: null | string;
      platform_fee: bigint;
      provider_reference: null | string;
      repayment_id: null | string;
      /** Null for a payment of what a customer owes: it has no sale. */
      sale_id: null | string;
      status: AttemptStatus;
    }[]
  >`
    SELECT a.amount, a.business_id, a.channel, a.marketing_opt_in,
           a.payer_msisdn, a.platform_charge_id, a.platform_fee,
           a.provider_reference,
           a.repayment_id, a.status, t.sale_id
    FROM payment_attempt a
    LEFT JOIN sale_tender t
      ON t.business_id = a.business_id AND t.id = a.tender_id
    WHERE a.id = ${attemptId}::uuid
    FOR UPDATE OF a`;
  if (!attempt) return null;
  const decision = decide(attempt, signal);
  if (decision.to === null) return null;

  const paid = signal.kind === "succeeded";
  const final = decision.to === "SUCCEEDED" || decision.to === "FAILED";
  await tx.paymentAttempt.updateMany({
    data: {
      status: decision.to,
      version: { increment: 1 },
      ...(decision.failureCode ? { failureCode: decision.failureCode } : {}),
      // Nothing more to ask once it is final; a stale one is asked at once.
      ...(final ? { awaitingCode: false, nextCheckAt: null } : {}),
      ...(signal.kind === "stale" ? { nextCheckAt: now } : {}),
      ...(paid ? { confirmedAt: now, confirmedVia: via } : {}),
      // What the merchant is paid out: the amount less both fees (D16).
      ...(paid && reported.feeMinor !== null
        ? {
            netAmount:
              attempt.amount - reported.feeMinor - attempt.platform_fee,
            providerFee: reported.feeMinor,
          }
        : {}),
      ...(paid && reported.providerReference && !attempt.provider_reference
        ? { providerReference: reported.providerReference }
        : {}),
    },
    where: { id: attemptId },
  });

  const about = {
    attemptId,
    businessId: attempt.business_id,
    saleId: attempt.sale_id,
  };
  if (decision.exception && signal.kind === "succeeded") {
    await raiseException(tx, {
      ...about,
      detail: {
        asked: attempt.amount.toString(),
        confirmed: signal.amountMinor.toString(),
        currency: signal.currency,
      },
      kind: decision.exception,
    });
    return decision.exception;
  }
  if (!decision.settle) return null;
  // The payer ticked the box, or said yes on the USSD menu, to hear from
  // this business (design 7.18): now that they have paid, they are its
  // customer by the number they paid from, and that act is theirs. Written
  // once an attempt.
  if (attempt.marketing_opt_in)
    await recordConsent(tx, {
      businessId: attempt.business_id,
      customerId: await customerFromPayer(
        tx,
        attempt.business_id,
        attempt.payer_msisdn,
      ),
      granted: true,
      id: attemptId,
      occurredAt: now,
      source: attempt.channel === "USSD" ? "USSD" : "PAYMENT_PAGE",
      wordingVersion: CONSENT_WORDING.version,
    });
  if (attempt.repayment_id) {
    if (await completeRepayment(tx, attempt.repayment_id, now)) return null;
    // The link was paid already, or replaced or cancelled: the customer's
    // book takes no second payment by itself.
    await raiseException(tx, {
      ...about,
      detail: { amount: attempt.amount.toString(), repayment: "not open" },
      kind: "DUPLICATE_PAYMENT",
    });
    return "DUPLICATE_PAYMENT";
  }
  if (attempt.platform_charge_id) {
    if (await completeCharge(tx, attempt.platform_charge_id, now)) return null;
    // Paid already, or cancelled: nothing more is given by itself.
    await raiseException(tx, {
      ...about,
      detail: { amount: attempt.amount.toString(), charge: "not open" },
      kind: "DUPLICATE_PAYMENT",
    });
    return "DUPLICATE_PAYMENT";
  }
  if (!attempt.sale_id) return null;
  if (await completeDigitalSale(tx, attempt.sale_id, now, attempt.payer_msisdn))
    return null;

  // The money moved, and the sale cannot take it: another payment already
  // completed it, or its time ran out. A person decides (design 7.15).
  const sale = await tx.sale.findFirstOrThrow({
    select: { status: true },
    where: { id: attempt.sale_id },
  });
  const kind =
    sale.status === "COMPLETED" ? "DUPLICATE_PAYMENT" : "LATE_SUCCESS";
  await raiseException(tx, {
    ...about,
    detail: { amount: attempt.amount.toString(), saleStatus: sale.status },
    kind,
  });
  return kind;
}
