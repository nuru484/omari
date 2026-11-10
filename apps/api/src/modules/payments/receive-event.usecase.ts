import { newId } from "@omari/core";

import { env } from "../../platform/config";
import { appDb, isUniqueViolation, withTenant } from "../../platform/db";
import { logger, reportError } from "../../platform/logging";
import { completeDigitalSale } from "../sales";
import { LIVE_ATTEMPT } from "./domain/pay-state";
import { attemptByReference } from "./infra/attempt-lookup";
import {
  isSigned,
  type MemoryEvent,
  PROVIDER,
  zMemoryEvent,
} from "./infra/memory-provider";

const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= max
    ? value
    : null;

/**
 * Takes a provider's event (design 7.11): checks the signature on the bytes
 * as they arrived, stores the event before anything acts on it, then acts.
 * Returns false for an event the provider did not sign, which is kept as
 * invalid and changes nothing. A signed event is stored once by its id, so
 * a resend does nothing (S3).
 *
 * ponytail: processed in the request. The provider-events queue, with
 * retries and a dead letter, arrives with the payments phase (4.3); until
 * then an event whose processing throws stays stored with its error.
 */
export async function receiveEvent(
  rawBody: Buffer,
  signature: string | undefined,
): Promise<boolean> {
  const secret = env.MEMORY_PROVIDER_SECRET;
  if (!secret) return false;
  const valid = isSigned(secret, rawBody, signature);
  const raw = rawBody.toString("utf8");
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // Kept as it came; there is nothing to read from it.
  }
  const fields = (body ?? {}) as Record<string, unknown>;
  const id = newId();
  try {
    await appDb.providerEvent.create({
      data: {
        // A forged event gets no event id, so it cannot block the real one.
        eventId: valid ? text(fields.id, 120) : null,
        id,
        kind: text(fields.kind, 40),
        provider: PROVIDER,
        rawBody: raw,
        reference: text(fields.reference, 60),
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

  const event = zMemoryEvent.safeParse(body);
  const outcome = event.success
    ? await process(event.data).catch((error: unknown) => {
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
async function process(event: MemoryEvent): Promise<string | null> {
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

    // Of two success events, the second waits on the row and then moves nothing.
    const moved = await tx.paymentAttempt.updateMany({
      data: {
        confirmedAt: new Date(),
        confirmedVia: "EVENT",
        status: "SUCCEEDED",
        version: { increment: 1 },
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
    if (event.amount !== attempt.amount) return "AMOUNT_MISMATCH";
    return (await completeDigitalSale(tx, attempt.tender.saleId))
      ? null
      : "LATE_SUCCESS";
  });
}
