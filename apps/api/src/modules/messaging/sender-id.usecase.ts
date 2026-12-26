import { AppError, newId, type SenderIdView } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { requireTrading, withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";

/*
 * The name a business's messages come from (design 7.20, D17). Until a
 * person at Omari has registered a business's own name with the providers
 * and approved it, its messages carry Omari's shared name.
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

async function read(tx: Tx, businessId: string): Promise<SenderIdView> {
  const inUse = await approvedSender(tx, businessId);
  const latest = await tx.senderId.findFirst({
    orderBy: { id: "desc" },
    where: { businessId },
  });
  return {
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
 * time; asking for the name already in use changes nothing.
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
        const id = newId();
        await tx.senderId.create({
          data: { businessId, id, name, requestedBy: actor.membershipId },
        });
        await appendEvent(tx, {
          aggregateId: id,
          aggregateType: "sender_id",
          payload: { businessId },
          type: "sender_id.requested",
        });
        await writeAudit(tx, {
          action: "sender_id.requested",
          actor: { id: actor.personId, type: "PERSON" },
          after: { name },
          realm: actor.via,
          resource: { id, type: "sender_id" },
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
