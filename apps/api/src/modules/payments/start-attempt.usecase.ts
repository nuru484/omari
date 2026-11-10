import {
  AppError,
  Money,
  newId,
  type PayerNetwork,
  type PayView,
  percentOf,
} from "@omari/core";

import type { ChargeResult } from "./domain/provider";

import { isUniqueViolation, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { readBusiness } from "../businesses";
import { waitForPayment } from "../sales";
import { collectionProvider, notifyUrl } from "./infra/providers";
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
  const provider = collectionProvider();
  const { businessId, saleId } = await scopeOfToken(payToken);
  // Omari's fee is worked out now and kept on the attempt: a later change
  // of rate does not reach back (D16).
  const feeRate = await setting("fee.platform_basis_points");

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
    // A payment in progress is waited for as long as a sale may wait.
    await waitForPayment(tx, saleId);
    // Where this money goes is fixed here, for good (INV-8).
    const destination = await activeDestination(tx, businessId);
    const id = newId();
    const amount = payment.sale.tender.amount;
    const created = {
      amount,
      business: business.name,
      number: payment.view.number,
      payeeCode: destination.providerPayeeCode,
      platformFee: percentOf(Money.of(amount), feeRate),
      reference: `omr_${id}`,
    };
    await tx.paymentAttempt.create({
      data: {
        amount: created.amount,
        businessId,
        channel: "QR_DYNAMIC",
        id,
        // The sweep asks the provider about it from here on, until it is final.
        nextCheckAt: new Date(Date.now() + 30_000),
        payerMsisdn: payer.msisdn,
        payerNetwork: payer.network,
        platformFee: created.platformFee,
        provider: provider.key,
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

  const answer = await provider
    .charge({
      amountMinor: attempt.amount,
      description: `${attempt.business.slice(0, 40)}, sale ${attempt.number}`,
      msisdn: payer.msisdn,
      network: payer.network,
      notifyUrl: notifyUrl(provider.key),
      payeeCode: attempt.payeeCode,
      platformFeeMinor: attempt.platformFee,
      reference: attempt.reference,
    })
    .catch((error: unknown): ChargeResult => {
      // No answer is not a refusal: money may still move (S4).
      reportError(error, { attemptId: attempt.id }, "provider did not answer");
      return { providerReference: null, status: "unknown" };
    });

  return withTenant(businessId, async (tx) => {
    // Only from CREATED: the provider's event can arrive before its answer.
    await tx.paymentAttempt.updateMany({
      data: {
        status:
          answer.status === "pending"
            ? "PENDING"
            : answer.status === "refused"
              ? "FAILED"
              : "UNKNOWN",
        version: { increment: 1 },
        ...(answer.providerReference
          ? { providerReference: answer.providerReference }
          : {}),
        ...(answer.status === "refused" ? { failureCode: "REFUSED" } : {}),
      },
      where: { id: attempt.id, status: "CREATED" },
    });
    const payment = await readPayment(tx, saleId);
    if (!payment) throw new AppError("NOT_FOUND", "sale takes no payment");
    return payment.view;
  });
}
