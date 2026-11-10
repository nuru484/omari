import { AppError, newId } from "@omari/core";

import type { CollectionProvider, InboundEvent } from "./domain/provider";

import { appDb, isUniqueViolation, withTenant } from "../../platform/db";
import { logger, reportError } from "../../platform/logging";
import { completeDigitalSale } from "../sales";
import { LIVE_ATTEMPT } from "./domain/pay-state";
import { attemptByReference } from "./infra/attempt-lookup";
import { providerByKey } from "./infra/providers";

/**
 * Takes a provider's event (design 7.11): checks the signature on the bytes
 * as they arrived, by the provider's own scheme, stores the event before
 * anything acts on it, then acts. Returns false for an event the provider
 * did not sign, which is kept as invalid and changes nothing. A signed
 * event is stored once by its id, so a resend does nothing (S3).
 *
 * ponytail: processed in the request. The provider-events queue, with
 * retries and a dead letter, arrives with the payments phase (4.3); until
 * then an event whose processing throws stays stored with its error.
 */
export async function receiveEvent(
  providerKey: string,
  rawBody: Buffer,
  headers: Record<string, string | undefined>,
): Promise<boolean> {
  const provider = providerByKey(providerKey);
  if (!provider) throw new AppError("NOT_FOUND", "no such provider");
  return receiveFrom(provider, rawBody, headers);
}

async function receiveFrom(
  provider: CollectionProvider,
  rawBody: Buffer,
  headers: Record<string, string | undefined>,
): Promise<boolean> {
  const valid = provider.verifyEvent(rawBody, headers);
  const event = provider.parseEvent(rawBody);
  const id = newId();
  try {
    await appDb.providerEvent.create({
      data: {
        // A forged event gets no event id, so it cannot block the real one.
        eventId: valid ? (event?.eventId ?? null) : null,
        id,
        kind: event?.kind ?? null,
        provider: provider.key,
        rawBody: rawBody.toString("utf8"),
        reference: event?.reference ?? null,
        signatureValid: valid,
      },
    });
  } catch (error) {
    if (isUniqueViolation(error)) return true;
    throw error;
  }
  if (!valid) {
    logger.warn({ eventId: id }, "provider event with a bad signature");
    return false;
  }

  const outcome = event
    ? await process(event).catch((error: unknown) => {
        reportError(error, { eventId: id }, "provider event failed");
        return "FAILED_TO_PROCESS";
      })
    : "UNREADABLE";
  if (outcome) logger.error({ eventId: id, outcome }, "provider event held");
  await appDb.providerEvent.update({
    data: {
      processedAt: outcome === "FAILED_TO_PROCESS" ? null : new Date(),
      processingError: outcome,
    },
    where: { id },
  });
  return true;
}

/**
 * Applies one signed event to its attempt. Returns null when there was
 * nothing left for a person, or the name of what was found and left alone.
 * Only this function sets SUCCEEDED (INV-7).
 */
async function process(event: InboundEvent): Promise<string | null> {
  const found = await attemptByReference(event.reference);
  if (!found) return "ATTEMPT_NOT_FOUND";
  const { attemptId, businessId } = found;
  const live = { id: attemptId, status: { in: [...LIVE_ATTEMPT] } };

  return withTenant(businessId, async (tx) => {
    if (event.kind === "charge.failed") {
      await tx.paymentAttempt.updateMany({
        data: {
          failureCode: "DECLINED",
          status: "FAILED",
          version: { increment: 1 },
        },
        where: live,
      });
      return null;
    }

    const before = await tx.paymentAttempt.findFirstOrThrow({
      select: {
        amount: true,
        platformFee: true,
        providerReference: true,
      },
      where: { id: attemptId },
    });
    // What the merchant is paid out: the amount less both fees (D16). Left
    // open when the event does not say what the provider took.
    const net =
      event.feeMinor === null
        ? null
        : before.amount - event.feeMinor - before.platformFee;
    // Of two success events, the second waits on the row and then moves nothing.
    const moved = await tx.paymentAttempt.updateMany({
      data: {
        confirmedAt: new Date(),
        confirmedVia: "EVENT",
        status: "SUCCEEDED",
        version: { increment: 1 },
        ...(event.feeMinor === null
          ? {}
          : { netAmount: net, providerFee: event.feeMinor }),
        ...(event.providerReference && !before.providerReference
          ? { providerReference: event.providerReference }
          : {}),
      },
      where: live,
    });
    const attempt = await tx.paymentAttempt.findFirstOrThrow({
      select: {
        amount: true,
        status: true,
        tender: { select: { saleId: true } },
      },
      where: { id: attemptId },
    });
    if (moved.count === 0)
      // ponytail: a success after a failure needs a person and an alert; the
      // exception queue arrives with the payments phase (4.3).
      return attempt.status === "SUCCEEDED" ? null : "SUCCESS_AFTER_FINAL";
    if (event.currency !== "GHS" || event.amountMinor !== attempt.amount)
      return "AMOUNT_MISMATCH";
    return (await completeDigitalSale(tx, attempt.tender.saleId))
      ? null
      : "LATE_SUCCESS";
  });
}
