import { AppError, newId, type SenderIdView } from "@omari/core";

import type { PlatformCharge } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { requireTrading, withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { setting } from "../../platform/settings";
import { dropOpenCharges, openCharge, raiseCharge } from "./charge";

/*
 * The name a business's messages come from (design 7.20, D17). Until a
 * person at Omari has registered a business's own name with the providers
 * and approved it, its messages carry Omari's shared name. Asking may
 * cost a fee, set in the console: the request is made once it is paid.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** The business's own approved sender name, or null while it uses the shared one. */
export async function approvedSender(
  tx: Tx,
  businessId: string,
): Promise<null | string> {
  const own = await tx.senderId.findFirst({
    select: { name: true },
    where: { businessId, status: "APPROVED" },
  });
  return own?.name ?? null;
}

const latestOf = (tx: Tx, businessId: string) =>
  tx.senderId.findFirst({ orderBy: { id: "desc" }, where: { businessId } });

/**
 * What asking costs now; null when nothing. A name that was paid for and
 * then refused is asked for again without paying.
 */
async function feeOwed(tx: Tx, businessId: string): Promise<bigint | null> {
  const fee = BigInt(await setting("sms.sender_name_fee_ghs")) * 100n;
  if (fee === 0n) return null;
  const latest = await latestOf(tx, businessId);
  return latest?.status === "REJECTED" && latest.chargeId ? null : fee;
}

/** Puts a name in the queue a person at Omari works through. */
async function ask(
  tx: Tx,
  request: {
    businessId: string;
    chargeId: null | string;
    name: string;
    requestedBy: string;
  },
): Promise<string> {
  const id = newId();
  await tx.senderId.create({ data: { ...request, id } });
  await appendEvent(tx, {
    aggregateId: id,
    aggregateType: "sender_id",
    payload: { businessId: request.businessId },
    type: "sender_id.requested",
  });
  return id;
}

/** The fee has been paid: the name is asked for, in the payment's transaction. */
export const senderNamePaid = (
  tx: Tx,
  charge: Pick<
    PlatformCharge,
    "businessId" | "createdBy" | "id" | "senderName"
  >,
): Promise<string> =>
  ask(tx, {
    businessId: charge.businessId,
    chargeId: charge.id,
    name: charge.senderName ?? "",
    requestedBy: charge.createdBy ?? charge.businessId,
  });

async function read(tx: Tx, businessId: string): Promise<SenderIdView> {
  const inUse = await approvedSender(tx, businessId);
  const latest = await latestOf(tx, businessId);
  return {
    fee: ((await feeOwed(tx, businessId)) ?? 0n).toString(),
    inUse,
    request:
      latest && (latest.status === "REQUESTED" || latest.status === "REJECTED")
        ? {
            at: latest.requestedAt.toISOString(),
            name: latest.name,
            reason: latest.reason,
            status: latest.status,
          }
        : null,
    shared: env.SMS_SENDER_ID,
    unpaid: await openCharge(tx, businessId, "SENDER_NAME"),
  };
}

export const senderIdOf = (
  session: Session,
  businessId: string,
): Promise<SenderIdView> =>
  withActor(session, businessId, "campaign.manage", (tx) =>
    read(tx, businessId),
  );

/**
 * Asks for a sender name of the business's own. One request waits at a
 * time; asking for the name already in use changes nothing. While asking
 * costs a fee, this makes something to pay, and paying it makes the request.
 */
export async function requestSenderId(
  session: Session,
  businessId: string,
  name: string,
): Promise<SenderIdView> {
  try {
    return await withActor(
      session,
      businessId,
      "campaign.manage",
      async (tx, actor) => {
        requireTrading(actor);
        if ((await approvedSender(tx, businessId)) === name)
          return read(tx, businessId);
        const waiting = await tx.senderId.count({
          where: { businessId, status: "REQUESTED" },
        });
        if (waiting > 0)
          throw new AppError("CONFLICT", "a sender name is already waiting");
        const fee = await feeOwed(tx, businessId);
        if (fee === null) await dropOpenCharges(tx, businessId, "SENDER_NAME");
        const id =
          fee === null
            ? await ask(tx, {
                businessId,
                chargeId: (await latestOf(tx, businessId))?.chargeId ?? null,
                name,
                requestedBy: actor.membershipId,
              })
            : await raiseCharge(tx, {
                amount: fee,
                businessId,
                createdBy: actor.membershipId,
                kind: "SENDER_NAME",
                senderName: name,
              });
        await writeAudit(tx, {
          action:
            fee === null ? "sender_id.requested" : "sender_id.purchase_started",
          actor: { id: actor.personId, type: "PERSON" },
          after: { name, ...(fee === null ? {} : { amount: fee.toString() }) },
          realm: actor.via,
          resource: {
            id,
            type: fee === null ? "sender_id" : "platform_charge",
          },
        });
        return read(tx, businessId);
      },
    );
  } catch (error) {
    // Two requests at once: the other one is the one that waits.
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "a sender name is already waiting");
    throw error;
  }
}
