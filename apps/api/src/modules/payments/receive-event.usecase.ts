import { AppError, newId } from "@omari/core";

import type { CollectionProvider, InboundEvent } from "./domain/provider";

import { appDb, isUniqueViolation, opsDb, withTenant } from "../../platform/db";
import {
  alert,
  currentContext,
  logger,
  reportError,
} from "../../platform/logging";
import { claim } from "../../platform/rate-limit";
import { applySignal } from "./apply-signal.usecase";
import { attemptByReference } from "./infra/attempt-lookup";
import { ownAccountOf, providerByKey } from "./infra/providers";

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
  // Anyone can post here, so only so many forgeries from one address are
  // kept as evidence: the rest are refused without a row.
  if (
    !valid &&
    !(await claim(`forged:${currentContext()?.ip ?? "unknown"}`, 20, 3600))
  )
    return false;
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

/**
 * Takes an event for a shop's own account, at the address made for it. That
 * account may serve the shop's other sales too: what does not name a
 * payment Omari started is neither kept nor acted on. The provider is always
 * asked before a success counts: Hubtel signs nothing, and the key Paystack
 * signs with is the shop's own.
 *
 * Nothing is tried again here: the sweep asks about every payment that is
 * still open, so a lost event only delays the news.
 */
export async function receiveOwnEvent(
  webhookToken: string,
  rawBody: Buffer,
  headers: Record<string, string | undefined>,
): Promise<boolean> {
  const account = await opsDb.ownPaymentAccount.findUnique({
    select: { businessId: true, provider: true },
    where: { webhookToken },
  });
  if (!account) throw new AppError("NOT_FOUND", "no such account");
  const { businessId } = account;
  const own = await withTenant(businessId, (tx) =>
    ownAccountOf(tx, businessId, account.provider),
  );
  if (!own) throw new AppError("NOT_FOUND", "no such account");
  const { provider } = own;
  if (!provider.verifyEvent(rawBody, headers)) return false;
  const event = provider.parseEvent(rawBody);
  if (!event) return true;
  const found = await attemptByReference(event.reference);
  if (found?.businessId !== businessId) return true;
  const made = await withTenant(businessId, (tx) =>
    tx.paymentAttempt.count({
      where: { id: found.attemptId, ownAccount: true, provider: provider.key },
    }),
  );
  if (made === 0) return true;
  try {
    await appDb.providerEvent.create({
      data: {
        eventId: event.eventId.slice(0, 120),
        id: newId(),
        kind: event.kind,
        processedAt: new Date(),
        provider: `own_${provider.key}`,
        rawBody: rawBody.toString("utf8").slice(0, FORGED_KEPT),
        reference: event.reference,
        signatureValid: !provider.unsigned,
      },
    });
  } catch (error) {
    // Said before; a success not yet confirmed is still worth asking about.
    if (!isUniqueViolation(error)) throw error;
  }
  if (event.kind === "charge.failed") {
    await process(event);
    return true;
  }
  const said = await provider.fetchStatus(event.reference);
  if (said.status === "succeeded")
    await withTenant(businessId, (tx) =>
      applySignal(
        tx,
        found.attemptId,
        { amountMinor: said.amountMinor, currency: "GHS", kind: "succeeded" },
        "STATUS_QUERY",
        { feeMinor: said.feeMinor, providerReference: said.providerReference },
      ),
    );
  return true;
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
