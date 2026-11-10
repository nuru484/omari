import { AppError, newId, type PayerNetwork, type PayView } from "@omari/core";

import { env } from "../../platform/config";
import { isUniqueViolation, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { readBusiness } from "../businesses";
import { charge, PROVIDER } from "./infra/memory-provider";
import { readPayment, scopeOfToken } from "./pay-view.usecase";
import { activeDestination } from "./settlement.usecase";

/**
 * Starts one payment for a sale (design 7.11). The attempt is committed
 * first, so there is a record before any money can move. The provider is
 * called outside the transaction, and its answer recorded: accepted is
 * PENDING, refused is FAILED, and no answer is UNKNOWN, which is never
 * retried with a second charge (S4).
 *
 * ponytail: no limit per number, address or token yet (build plan 4.5).
 * The memory provider prompts nobody; a real provider must not go live
 * without them.
 */
export async function startAttempt(
  payToken: string,
  payer: { msisdn: string; network: PayerNetwork },
): Promise<PayView> {
  const secret = env.MEMORY_PROVIDER_SECRET;
  if (!secret) throw new AppError("PROVIDER_UNAVAILABLE", "no provider set");
  const { businessId, saleId } = await scopeOfToken(payToken);

  const attempt = await withTenant(businessId, async (tx) => {
    // INV-15: a business suspended after the sale was made takes no payment.
    const business = await readBusiness(tx, businessId);
    if (business.status !== "APPROVED")
      throw new AppError("SALE_NOT_PAYABLE", `business is ${business.status}`);
    const payment = await readPayment(tx, saleId);
    if (!payment) throw new AppError("NOT_FOUND", "sale takes no payment");
    const { state } = payment.view;
    if (state === "WAITING") throw new AppError("ATTEMPT_IN_PROGRESS");
    if (state === "EXPIRED") throw new AppError("SALE_EXPIRED");
    if (state === "PAID") throw new AppError("SALE_NOT_PAYABLE");
    // Where this money goes is fixed here, for good (INV-8).
    const destination = await activeDestination(tx, businessId);
    const id = newId();
    const created = {
      amount: payment.sale.tender.amount,
      reference: `omr_${id}`,
    };
    await tx.paymentAttempt.create({
      data: {
        amount: created.amount,
        businessId,
        channel: "QR_DYNAMIC",
        id,
        payerMsisdn: payer.msisdn,
        payerNetwork: payer.network,
        provider: PROVIDER,
        providerPayeeCode: destination.providerPayeeCode,
        requestReference: created.reference,
        settlementAccountId: destination.id,
        tenderId: payment.sale.tender.id,
      },
    });
    return { ...created, id };
  }).catch((error: unknown) => {
    // Two submits at once: the index lets one attempt live (INV-6).
    if (isUniqueViolation(error)) throw new AppError("ATTEMPT_IN_PROGRESS");
    throw error;
  });

  const answer = await charge(secret, {
    amount: attempt.amount,
    msisdn: payer.msisdn,
    network: payer.network,
    reference: attempt.reference,
  }).catch((error: unknown) => {
    reportError(error, { attemptId: attempt.id }, "provider did not answer");
    return "UNKNOWN" as const;
  });

  return withTenant(businessId, async (tx) => {
    // Only from CREATED: the provider's event can arrive before its answer.
    await tx.paymentAttempt.updateMany({
      data: {
        status:
          answer === "ACCEPTED"
            ? "PENDING"
            : answer === "REFUSED"
              ? "FAILED"
              : "UNKNOWN",
        version: { increment: 1 },
        ...(answer === "REFUSED" ? { failureCode: "REFUSED" } : {}),
      },
      where: { id: attempt.id, status: "CREATED" },
    });
    const payment = await readPayment(tx, saleId);
    if (!payment) throw new AppError("NOT_FOUND", "sale takes no payment");
    return payment.view;
  });
}
