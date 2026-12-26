import {
  AppError,
  type OwnSmsInput,
  type OwnSmsView,
  type SmsBalance,
  type SmsCredentials,
  type SmsProviderName,
  zSmsCredentials,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { openField, sealField } from "../../platform/field-crypto";
import { setting } from "../../platform/settings";
import { ownGateway } from "../../platform/sms";
import { GatewayError, type SmsGateway } from "../../platform/sms-gateway";
import { openCharge, raiseCharge } from "./charge";

/*
 * Sending through a business's own account at an SMS provider. While it is
 * on, its messages to customers go through that account, under the name
 * registered there, and use none of Omari's credits: the provider charges
 * the business itself. The keys are sealed, and never shown again.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Whether the business's messages go through its own account now, and as whom. */
export const ownSender = (
  tx: Tx,
  businessId: string,
): Promise<null | { provider: string; senderName: string }> =>
  tx.ownSmsAccount.findFirst({
    select: { provider: true, senderName: true },
    where: { businessId, enabled: true },
  });

/** The gateway a business's own keys open; null once they were removed. */
export async function ownGatewayOf(
  tx: Tx,
  businessId: string,
): Promise<null | SmsGateway> {
  const row = await tx.ownSmsAccount.findUnique({ where: { businessId } });
  return (
    row &&
    ownGateway(
      zSmsCredentials.parse(
        JSON.parse(openField(row.credentialsEnc, businessId)),
      ),
      row.senderName,
    )
  );
}

/** What an account holds, or why that cannot be read. */
export async function readBalance(
  gateway: SmsGateway,
): Promise<{ balance: null | SmsBalance; problem: null | string }> {
  if (!gateway.readBalance) return { balance: null, problem: null };
  try {
    return { balance: await gateway.readBalance(), problem: null };
  } catch (error) {
    return {
      balance: null,
      problem:
        error instanceof GatewayError
          ? error.message
          : "The provider did not answer",
    };
  }
}

const feeNow = async () =>
  BigInt(await setting("sms.own_account_fee_ghs")) * 100n;

/** Paid for once, added while it was free, or free now. */
const isOpen = async (tx: Tx, businessId: string, fee: bigint) =>
  fee === 0n ||
  (await tx.ownSmsAccount.count({ where: { businessId } })) > 0 ||
  (await tx.platformCharge.count({
    where: { businessId, kind: "OWN_SMS", status: "PAID" },
  })) > 0;

export async function ownSmsOf(
  session: Session,
  businessId: string,
): Promise<OwnSmsView> {
  const fee = await feeNow();
  const read = await withActor(
    session,
    businessId,
    "settings.business",
    async (tx) => ({
      gateway: await ownGatewayOf(tx, businessId),
      open: await isOpen(tx, businessId, fee),
      row: await tx.ownSmsAccount.findUnique({ where: { businessId } }),
      unpaid: await openCharge(tx, businessId, "OWN_SMS"),
    }),
  );
  // Asked outside the transaction: no connection waits on a provider.
  const state = read.gateway ? await readBalance(read.gateway) : null;
  return {
    account:
      read.row && state
        ? {
            ...state,
            enabled: read.row.enabled,
            keyHint: read.row.keyHint,
            provider: read.row.provider as SmsProviderName,
            senderName: read.row.senderName,
          }
        : null,
    fee: fee.toString(),
    open: read.open,
    unpaid: read.unpaid && {
      amount: read.unpaid.amount,
      payPath: read.unpaid.payPath,
    },
  };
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
    resource: { id: actor.businessId, type: "own_sms_account" },
  });

/** Starts paying for it. Nothing to pay when it is free or paid already. */
export async function buyOwnSms(
  session: Session,
  businessId: string,
): Promise<OwnSmsView> {
  const fee = await feeNow();
  await withActor(
    session,
    businessId,
    "settings.business",
    async (tx, actor) => {
      requireTrading(actor);
      if (await isOpen(tx, businessId, fee))
        throw new AppError("CONFLICT", "it is open already");
      if (await openCharge(tx, businessId, "OWN_SMS")) return;
      await raiseCharge(tx, {
        amount: fee,
        businessId,
        createdBy: actor.membershipId,
        kind: "OWN_SMS",
      });
      await audit(tx, actor, "own_sms.purchase_started", {
        amount: fee.toString(),
      });
    },
  );
  return ownSmsOf(session, businessId);
}

const secretOf = (keys: SmsCredentials) =>
  keys.provider === "hubtel" ? keys.clientSecret : keys.apiKey;

/**
 * Keeps an account's keys, once its provider has accepted them where it
 * offers a way to ask, and turns it on.
 */
export async function saveOwnSms(
  session: Session,
  businessId: string,
  input: OwnSmsInput,
): Promise<OwnSmsView> {
  const fee = await feeNow();
  const allowed = async (tx: Tx, actor: Actor) => {
    requireTrading(actor);
    if (!(await isOpen(tx, businessId, fee)))
      throw new AppError("FORBIDDEN", "its own SMS account is not paid for");
  };
  await withActor(session, businessId, "settings.business", allowed);
  const { credentials, senderName } = input;
  const gateway = ownGateway(credentials, senderName);
  try {
    await gateway.checkCredential?.();
  } catch (error) {
    throw new AppError(
      "SMS_KEYS_REFUSED",
      error instanceof Error ? error.message : "refused",
    );
  }
  const data = {
    credentialsEnc: sealField(JSON.stringify(credentials), businessId),
    enabled: true,
    keyHint: secretOf(credentials).slice(-4),
    provider: credentials.provider,
    senderName,
    updatedAt: new Date(),
  };
  await withActor(
    session,
    businessId,
    "settings.business",
    async (tx, actor) => {
      await allowed(tx, actor);
      await tx.ownSmsAccount.upsert({
        create: { ...data, businessId },
        update: data,
        where: { businessId },
      });
      await audit(tx, actor, "own_sms.saved", {
        provider: data.provider,
        senderName,
      });
    },
  );
  return ownSmsOf(session, businessId);
}

/** Goes back to Omari's texts, or returns to its own; the keys are kept. */
export async function switchOwnSms(
  session: Session,
  businessId: string,
  enabled: boolean,
): Promise<OwnSmsView> {
  await withActor(
    session,
    businessId,
    "settings.business",
    async (tx, actor) => {
      requireTrading(actor);
      const changed = await tx.ownSmsAccount.updateMany({
        data: { enabled, updatedAt: new Date() },
        where: { businessId },
      });
      if (changed.count === 0)
        throw new AppError("NOT_FOUND", "no account of its own");
      await audit(tx, actor, "own_sms.switched", { enabled });
    },
  );
  return ownSmsOf(session, businessId);
}

/** Forgets the keys. What was paid for stays paid for. */
export async function removeOwnSms(
  session: Session,
  businessId: string,
): Promise<OwnSmsView> {
  await withActor(
    session,
    businessId,
    "settings.business",
    async (tx, actor) => {
      const gone = await tx.ownSmsAccount.deleteMany({ where: { businessId } });
      if (gone.count > 0) await audit(tx, actor, "own_sms.removed", {});
    },
  );
  return ownSmsOf(session, businessId);
}
