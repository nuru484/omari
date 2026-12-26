import {
  AppError,
  type CollectionView,
  newToken,
  PAYMENT_PROVIDER_WORDS,
  type PaymentCredentials,
  type PaymentProviderName,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import type { Tx } from "../../platform/db";
import { sealField } from "../../platform/field-crypto";
import { reportError } from "../../platform/logging";
import { sendSms } from "../../platform/sms";
import { ownNotifyUrl, ownProvider } from "./infra/providers";

/*
 * A business's own accounts at Paystack and Hubtel (owner, 26 December
 * 2026). Where Omari has moved a business to one, its owner adds the keys
 * here, with no one at Omari in between: the money then goes straight to
 * that account, and Omari's fee is recorded on each payment for the
 * provider to pass on, as agreed with it. Keys are checked with the
 * provider before they are kept, sealed, and never shown again.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Where the money goes is the owner's alone. */
const OWNER = "settlement.manage";

async function read(tx: Tx, businessId: string): Promise<CollectionView> {
  const business = await tx.business.findUniqueOrThrow({
    select: { collectionMode: true },
    where: { id: businessId },
  });
  const rows = await tx.ownPaymentAccount.findMany({
    orderBy: { provider: "desc" },
    where: { businessId },
  });
  return {
    accounts: rows.map((row) => ({
      addedAt: row.createdAt.toISOString(),
      inUse: row.inUse,
      keyHint: row.keyHint,
      live: row.live,
      provider: row.provider as PaymentProviderName,
      // Hubtel is told with every payment; Paystack is told once, by hand.
      webhookUrl:
        row.provider === "paystack" ? ownNotifyUrl(row.webhookToken) : null,
    })),
    mode: business.collectionMode,
    serverAddress: env.OUTBOUND_IP ?? null,
  };
}

export const collectionView = (
  session: Session,
  businessId: string,
): Promise<CollectionView> =>
  withActor(session, businessId, OWNER, (tx) => read(tx, businessId));

/** Omari chooses who may be paid on an account of their own. */
async function requireOwnAllowed(tx: Tx, businessId: string): Promise<void> {
  const business = await tx.business.findUniqueOrThrow({
    select: { collectionMode: true },
    where: { id: businessId },
  });
  if (business.collectionMode === "OMARI")
    throw new AppError("FORBIDDEN", "Omari takes its payments");
}

/** The keys a payment still in progress would be asked about with must stay. */
async function requireSettled(
  tx: Tx,
  businessId: string,
  provider: string,
): Promise<void> {
  const open = await tx.paymentAttempt.count({
    where: {
      businessId,
      ownAccount: true,
      provider,
      status: { in: ["CREATED", "PENDING", "UNKNOWN"] },
    },
  });
  if (open > 0) throw new AppError("PAYMENTS_STILL_WAITING", provider);
}

const audit = (
  tx: Tx,
  actor: Actor,
  action: string,
  after: Record<string, boolean | string>,
) =>
  writeAudit(tx, {
    action,
    actor: { id: actor.personId, type: "PERSON" },
    after,
    realm: actor.via,
    resource: { id: actor.businessId, type: "own_payment_account" },
  });

/** Says to the owner's own phone where the money goes now: a change nobody asked for is seen at once. */
async function tellOwner(businessId: string, session: Session, now: string) {
  const told = await withActor(session, businessId, OWNER, (tx) =>
    tx.membership.findFirst({
      select: {
        business: { select: { name: true } },
        person: { select: { phone: true } },
      },
      where: { businessId, role: "OWNER", status: "ACTIVE" },
    }),
  );
  if (!told) return;
  await sendSms({
    text: `Omari: mobile money paid to ${told.business.name.slice(0, 30)} now goes to ${now}. Not you? Contact Omari support at once.`,
    to: told.person.phone,
  }).catch((error: unknown) => {
    reportError(error, { businessId }, "payment account notice not sent");
  });
}

const goesTo = (provider: PaymentProviderName) =>
  `your own ${PAYMENT_PROVIDER_WORDS[provider]} account`;

const secretOf = (keys: PaymentCredentials) =>
  keys.provider === "paystack" ? keys.secretKey : keys.clientSecret;

/**
 * Keeps an account's keys once its provider has accepted them. The first
 * one added is used from then on; another waits to be chosen.
 */
export async function saveOwnAccount(
  session: Session,
  businessId: string,
  keys: PaymentCredentials,
): Promise<CollectionView> {
  const { provider } = keys;
  const allowed = async (tx: Tx, actor: Actor) => {
    requireTrading(actor);
    await requireOwnAllowed(tx, businessId);
    await requireSettled(tx, businessId, provider);
  };
  await withActor(session, businessId, OWNER, allowed);
  const live =
    keys.provider !== "paystack" || keys.secretKey.startsWith("sk_live_");
  // A test key confirms payments nobody made, which a bank would then read.
  if (!live && env.NODE_ENV === "production")
    throw new AppError("PAYMENT_KEYS_TEST");
  try {
    await ownProvider(keys).checkCredential?.();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "PROVIDER_UNAVAILABLE",
      error instanceof Error ? error.message : "no answer",
    );
  }
  const data = {
    credentialsEnc: sealField(JSON.stringify(keys), businessId),
    keyHint: secretOf(keys).slice(-4),
    live,
    updatedAt: new Date(),
  };
  const { first, taking, view } = await withActor(
    session,
    businessId,
    OWNER,
    async (tx, actor) => {
      await allowed(tx, actor);
      // Two adding at once take turns, so one is in use, not both or none.
      await tx.$queryRaw`SELECT 1 FROM business WHERE id = ${businessId}::uuid FOR UPDATE`;
      const first =
        (await tx.ownPaymentAccount.count({
          where: { businessId, inUse: true },
        })) === 0;
      const { inUse } = await tx.ownPaymentAccount.upsert({
        create: {
          ...data,
          businessId,
          inUse: first,
          provider,
          webhookToken: newToken(),
        },
        select: { inUse: true },
        update: { ...data, ...(first ? { inUse: true } : {}) },
        where: { businessId_provider: { businessId, provider } },
      });
      await audit(tx, actor, "payment_account.saved", {
        inUse,
        live,
        provider,
      });
      return { first, taking: inUse, view: await read(tx, businessId) };
    },
  );
  // New keys on the account in use may be another account altogether.
  if (taking)
    await tellOwner(
      businessId,
      session,
      `${goesTo(provider)}${first ? "" : ", with new keys"}`,
    );
  return view;
}

/** Takes new payments through another of the business's own accounts. */
export async function chooseOwnAccount(
  session: Session,
  businessId: string,
  provider: PaymentProviderName,
): Promise<CollectionView> {
  const view = await withActor(
    session,
    businessId,
    OWNER,
    async (tx, actor) => {
      requireTrading(actor);
      // Held, so an operator moving the shop back at this moment waits.
      await tx.$queryRaw`SELECT 1 FROM business WHERE id = ${businessId}::uuid FOR UPDATE`;
      await requireOwnAllowed(tx, businessId);
      await tx.ownPaymentAccount.updateMany({
        data: { inUse: false, updatedAt: new Date() },
        where: { businessId, inUse: true },
      });
      const chosen = await tx.ownPaymentAccount.updateMany({
        data: { inUse: true, updatedAt: new Date() },
        where: { businessId, provider },
      });
      if (chosen.count !== 1)
        throw new AppError("NOT_FOUND", "no account there");
      await audit(tx, actor, "payment_account.chosen", { provider });
      return read(tx, businessId);
    },
  );
  await tellOwner(businessId, session, goesTo(provider));
  return view;
}

/** Forgets an account's keys. With no other in use, Omari's mode decides what happens next. */
export async function removeOwnAccount(
  session: Session,
  businessId: string,
  provider: PaymentProviderName,
): Promise<CollectionView> {
  const { view, was } = await withActor(
    session,
    businessId,
    OWNER,
    async (tx, actor) => {
      await requireSettled(tx, businessId, provider);
      const was = await tx.ownPaymentAccount.findUnique({
        select: { inUse: true },
        where: { businessId_provider: { businessId, provider } },
      });
      if (was) {
        await tx.ownPaymentAccount.delete({
          where: { businessId_provider: { businessId, provider } },
        });
        await audit(tx, actor, "payment_account.removed", { provider });
      }
      return { view: await read(tx, businessId), was };
    },
  );
  if (was?.inUse && view.mode !== "OWN")
    await tellOwner(businessId, session, "your payout wallet, through Omari");
  return view;
}
