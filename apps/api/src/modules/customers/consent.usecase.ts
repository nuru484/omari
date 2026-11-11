import {
  AppError,
  CONSENT_WORDING,
  type ConsentRecord,
  type ConsentSource,
  type ConsentState,
  type ConsentView,
  localPhone,
  newId,
  newToken,
  nextConsent,
  STOP_UNDO_MINUTES,
  type StopView,
} from "@omari/core";

import { requireApproved, withActor } from "../../platform/authz";
import { opsDb, type Tx, withTenant } from "../../platform/db";
import { resolveCustomer } from "./resolve";

/*
 * Consent to marketing messages (design 7.18). Every act of agreeing or of
 * withdrawing is an event, only ever added; the customer carries where the
 * events leave them, and both move in the same transaction. Withdrawing
 * takes effect the moment it is written (INV-10): whatever sends marketing
 * reads the customer's state at the moment it sends.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

export interface ConsentAct {
  /** The member of staff who recorded it, where one did. */
  actorId?: null | string;
  businessId: string;
  customerId: string;
  granted: boolean;
  /** Made by whoever records it, so that recording it twice is one event. */
  id?: string;
  occurredAt: Date;
  source: ConsentSource;
  /** The wording agreed to; none for a withdrawal. */
  wordingVersion: null | number;
}

/**
 * Writes an act of consent and moves the customer to where it leaves them,
 * in the caller's transaction. The customer's row is held first, so two
 * acts at once are taken one after the other.
 */
export async function recordConsent(
  tx: Tx,
  act: ConsentAct,
): Promise<ConsentState> {
  const { businessId, customerId } = act;
  const [held] = await tx.$queryRaw<{ consent: ConsentState }[]>`
    SELECT consent FROM customer
    WHERE business_id = ${businessId}::uuid AND id = ${customerId}::uuid
    FOR UPDATE`;
  if (!held) throw new AppError("NOT_FOUND", "no such customer");
  if (act.id) {
    const again = await tx.consentEvent.count({
      where: { businessId, id: act.id },
    });
    if (again > 0) return held.consent;
  }
  await tx.consentEvent.create({
    data: {
      actorId: act.actorId ?? null,
      businessId,
      customerId,
      granted: act.granted,
      id: act.id ?? newId(),
      occurredAt: act.occurredAt,
      source: act.source,
      wordingVersion: act.granted ? act.wordingVersion : null,
    },
  });
  const next = nextConsent(held.consent, act);
  if (next !== held.consent)
    await tx.customer.update({
      data: { consent: next, consentAt: act.occurredAt },
      where: { businessId_id: { businessId, id: customerId } },
    });
  return next;
}

/** Where a customer stands, with how their latest act came about. */
export async function consentOf(
  tx: Tx,
  customer: {
    businessId: string;
    consent: ConsentState;
    consentAt: Date | null;
    id: string;
  },
): Promise<ConsentView> {
  const { businessId } = customer;
  const latest =
    customer.consent === "NONE"
      ? null
      : await tx.consentEvent.findFirst({
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          select: { actorId: true, source: true },
          where: {
            businessId,
            customerId: customer.id,
            granted: customer.consent === "GRANTED",
          },
        });
  const actor = latest?.actorId
    ? await tx.membership.findUnique({
        select: { name: true, person: { select: { phone: true } } },
        where: { businessId_id: { businessId, id: latest.actorId } },
      })
    : null;
  return {
    at: customer.consentAt?.toISOString() ?? null,
    by: actor ? (actor.name ?? localPhone(actor.person.phone)) : null,
    source: latest?.source ?? null,
    state: customer.consent,
  };
}

/**
 * Staff record what a customer said: that they agreed, to the wording they
 * were shown, or that they asked to stop.
 */
export const setConsent = (
  session: Session,
  businessId: string,
  customerId: string,
  record: ConsentRecord,
): Promise<ConsentView> =>
  withActor(session, businessId, "customer.create", async (tx, actor) => {
    requireApproved(actor);
    const id = await resolveCustomer(tx, businessId, customerId);
    const customer = id
      ? await tx.customer.findUnique({
          where: { businessId_id: { businessId, id } },
        })
      : null;
    if (!customer) throw new AppError("NOT_FOUND", "no such customer");
    if (customer.anonymisedAt)
      throw new AppError("CONFLICT", "the customer was forgotten");
    await recordConsent(tx, {
      actorId: actor.membershipId,
      businessId,
      customerId: customer.id,
      granted: record.agreed,
      id: record.id,
      occurredAt: new Date(),
      source: "STAFF",
      wordingVersion: record.wordingVersion,
    });
    const now = await tx.customer.findUniqueOrThrow({
      where: { businessId_id: { businessId, id: customer.id } },
    });
    return consentOf(tx, now);
  });

/**
 * The token a customer's stop link carries, made the first time it is
 * needed: 128 random bits that name them to nobody.
 */
export async function stopTokenOf(
  tx: Tx,
  businessId: string,
  customerId: string,
): Promise<string> {
  const where = { businessId_id: { businessId, id: customerId } };
  const held = await tx.customer.findUniqueOrThrow({
    select: { stopToken: true },
    where,
  });
  if (held.stopToken) return held.stopToken;
  const stopToken = newToken();
  // Only where there is none: of two at once, the first one's stands.
  await tx.customer.updateMany({
    data: { stopToken },
    where: { businessId, id: customerId, stopToken: null },
  });
  return (
    (
      await tx.customer.findUniqueOrThrow({
        select: { stopToken: true },
        where,
      })
    ).stopToken ?? stopToken
  );
}

/** Whose stop link a token is: the business and the customer, or nothing. */
async function byStopToken(token: string) {
  const customer = await opsDb.customer.findUnique({
    select: { businessId: true, id: true },
    where: { stopToken: token },
  });
  if (!customer) return null;
  const business = await opsDb.business.findUniqueOrThrow({
    select: { name: true },
    where: { id: customer.businessId },
  });
  return { ...customer, business };
}

async function readStop(
  tx: Tx,
  businessId: string,
  customerId: string,
  business: string,
  now: Date,
): Promise<StopView> {
  const customer = await tx.customer.findUniqueOrThrow({
    select: { consent: true },
    where: { businessId_id: { businessId, id: customerId } },
  });
  const latest = await tx.consentEvent.findFirst({
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    select: { granted: true, occurredAt: true, source: true },
    where: { businessId, customerId },
  });
  return {
    business,
    // Only what this link stopped a moment ago can be undone by it.
    canUndo:
      customer.consent === "WITHDRAWN" &&
      latest?.source === "STOP_LINK" &&
      !latest.granted &&
      now.getTime() - latest.occurredAt.getTime() < STOP_UNDO_MINUTES * 60_000,
    state: customer.consent,
  };
}

/** What a stop link opens, or null when the token is nobody's. */
export async function stopView(
  token: string,
  now: Date = new Date(),
): Promise<null | StopView> {
  const whose = await byStopToken(token);
  if (!whose) return null;
  return withTenant(whose.businessId, (tx) =>
    readStop(tx, whose.businessId, whose.id, whose.business.name, now),
  );
}

/**
 * The customer stops this business's messages by their own link, at once,
 * or undoes that within a few minutes of doing it (design 7.18). Stopping
 * twice is once; an undo that is not open changes nothing.
 */
export async function stopMessages(
  token: string,
  action: "STOP" | "UNDO",
  now: Date = new Date(),
): Promise<null | StopView> {
  const whose = await byStopToken(token);
  if (!whose) return null;
  const { businessId, id } = whose;
  return withTenant(businessId, async (tx) => {
    const before = await readStop(tx, businessId, id, whose.business.name, now);
    if (action === "STOP" && before.state !== "WITHDRAWN")
      await recordConsent(tx, {
        businessId,
        customerId: id,
        granted: false,
        occurredAt: now,
        source: "STOP_LINK",
        wordingVersion: null,
      });
    if (action === "UNDO" && before.canUndo) {
      // They agree again to what they had agreed to.
      const agreed = await tx.consentEvent.findFirst({
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        select: { wordingVersion: true },
        where: { businessId, customerId: id, granted: true },
      });
      await recordConsent(tx, {
        businessId,
        customerId: id,
        granted: true,
        occurredAt: now,
        source: "STOP_LINK",
        wordingVersion: agreed?.wordingVersion ?? CONSENT_WORDING.version,
      });
    }
    return readStop(tx, businessId, id, whose.business.name, now);
  });
}
