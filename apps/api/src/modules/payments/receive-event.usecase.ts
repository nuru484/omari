import { AppError, newId } from "@omari/core";

import type { CollectionProvider, InboundEvent } from "./domain/provider";

import { appDb, isUniqueViolation, withTenant } from "../../platform/db";
import { alert, logger, reportError } from "../../platform/logging";
import { applySignal } from "./apply-signal.usecase";
import { attemptByReference } from "./infra/attempt-lookup";
import { providerByKey } from "./infra/providers";

/**
 * Takes a provider's event (design 7.11): checks the signature on the bytes
 * as they arrived, by the provider's own scheme, stores the event before
 * anything acts on it, then acts. Returns false for an event the provider
 * did not sign, which is kept as invalid and changes nothing. A signed
 * event is stored once by its id, so a resend does nothing (S3).
 *
 * The event is processed in the request, which is one short transaction,
 * so the provider hears 200 once its event has taken effect. One whose
 * processing fails stays stored with its error and is tried again by
 * `reprocessEvents`, up to a limit, then left for a person.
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

/** How much of an event nobody signed is kept. */
const FORGED_KEPT = 2000;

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
        // Anyone can post here: what was not signed is kept as evidence,
        // not in full, so the table cannot be filled 100 kB at a time.
        rawBody: valid
          ? rawBody.toString("utf8")
          : rawBody.toString("utf8").slice(0, FORGED_KEPT),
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
      attempts: 1,
      processedAt: outcome === "FAILED_TO_PROCESS" ? null : new Date(),
      processingError: outcome,
    },
    where: { id },
  });
  return true;
}

/** Applies one signed event to its attempt; see `applySignal`. */
async function process(event: InboundEvent): Promise<string | null> {
  const found = await attemptByReference(event.reference);
  if (!found) return "ATTEMPT_NOT_FOUND";
  return withTenant(found.businessId, (tx) =>
    applySignal(
      tx,
      found.attemptId,
      event.kind === "charge.success"
        ? {
            amountMinor: event.amountMinor,
            currency: event.currency,
            kind: "succeeded",
          }
        : { code: "DECLINED", kind: "failed" },
      "EVENT",
      { feeMinor: event.feeMinor, providerReference: event.providerReference },
    ),
  );
}

/** How often an event that keeps failing is tried before it is left for a person. */
const MOST_TRIES = 10;

/**
 * Tries again the signed events whose processing did not finish: the
 * process died, or the database was away. An event is stored before
 * anything acts on it, so none is lost; applying one twice changes nothing.
 */
export async function reprocessEvents(
  now: Date = new Date(),
): Promise<{ processed: number; stillFailing: number }> {
  const waiting = await appDb.providerEvent.findMany({
    orderBy: { receivedAt: "asc" },
    take: 100,
    where: {
      attempts: { lt: MOST_TRIES },
      processedAt: null,
      receivedAt: { lt: new Date(now.getTime() - 30_000) },
      signatureValid: true,
    },
  });
  let processed = 0;
  let stillFailing = 0;
  for (const stored of waiting) {
    const event = providerByKey(stored.provider)?.parseEvent(
      Buffer.from(stored.rawBody),
    );
    const outcome = event
      ? await process(event).catch((error: unknown) => {
          reportError(error, { eventId: stored.id }, "provider event failed");
          return "FAILED_TO_PROCESS";
        })
      : "UNREADABLE";
    if (outcome === "FAILED_TO_PROCESS") stillFailing++;
    else processed++;
    await appDb.providerEvent.update({
      data: {
        attempts: { increment: 1 },
        processedAt: outcome === "FAILED_TO_PROCESS" ? null : now,
        processingError: outcome,
      },
      where: { id: stored.id },
    });
  }
  if (stillFailing > 0)
    alert("provider events are not being processed", { stillFailing });
  return { processed, stillFailing };
}
