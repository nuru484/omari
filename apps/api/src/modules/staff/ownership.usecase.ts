import { AppError, newId } from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { requireTrading, withActor } from "../../platform/authz";
import { type Db, isUniqueViolation, opsDb } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { readMember, type Session } from "./staff.usecase";

/**
 * Asks to hand the business to another member (design 7.3). It needs a
 * fresh code, and nothing changes until an operator confirms it: until then
 * the owner is still the owner. One request is open at a time.
 */
export function requestOwnershipTransfer(
  session: { steppedUp: boolean } & Session,
  businessId: string,
  toMembershipId: string,
): Promise<{ transferId: string }> {
  return withActor(
    session,
    businessId,
    "ownership.transfer",
    async (tx, actor) => {
      requireTrading(actor);
      if (!session.steppedUp) throw new AppError("STEP_UP_REQUIRED");
      const target = await readMember(tx, businessId, toMembershipId);
      if (target.id === actor.membershipId || target.status !== "ACTIVE")
        throw new AppError("VALIDATION_FAILED", "not an active colleague");
      const transferId = newId();
      await tx.ownershipTransfer.create({
        data: {
          businessId,
          fromMembershipId: actor.membershipId,
          id: transferId,
          toMembershipId,
        },
      });
      await appendEvent(tx, {
        aggregateId: businessId,
        aggregateType: "business",
        payload: { businessId, transferId },
        type: "ownership.transfer_requested",
      });
      await writeAudit(tx, {
        action: "ownership.transfer_requested",
        actor: { id: actor.personId, type: "PERSON" },
        after: { toMembershipId },
        realm: actor.via,
        resource: { id: transferId, type: "ownership_transfer" },
      });
      return { transferId };
    },
  ).catch((error: unknown) => {
    if (isUniqueViolation(error)) throw new AppError("ALREADY_REQUESTED");
    throw error;
  });
}

export const cancelOwnershipTransfer = (
  session: Session,
  businessId: string,
): Promise<void> =>
  withActor(session, businessId, "ownership.transfer", async (tx, actor) => {
    const cancelled = await tx.ownershipTransfer.updateMany({
      data: { decidedAt: new Date(), status: "CANCELLED" },
      where: { businessId, status: "PENDING" },
    });
    if (cancelled.count === 0) throw new AppError("NOT_FOUND", "none open");
    await writeAudit(tx, {
      action: "ownership.transfer_cancelled",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
  });

/**
 * An operator confirms the open request: in one transaction the old owner
 * becomes a Manager and the chosen member the Owner, so the business has
 * exactly one owner before and after. Refused if either has since left or
 * been suspended.
 *
 * ponytail: operator sessions and `withOperatorScope` arrive with the
 * console (build plan 1.4), which calls this.
 */
export async function confirmOwnershipTransfer(
  reviewer: { operatorId: null | string },
  businessId: string,
  db: Db = opsDb,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
    const transfer = await tx.ownershipTransfer.findFirst({
      where: { businessId, status: "PENDING" },
    });
    if (!transfer) throw new AppError("NOT_FOUND", "no open transfer");
    const used = await tx.ownershipTransfer.updateMany({
      data: { decidedAt: new Date(), status: "CONFIRMED" },
      where: { businessId, id: transfer.id, status: "PENDING" },
    });
    if (used.count === 0) throw new AppError("CONFLICT", "already decided");
    // Access chosen for either before is not carried into their new role.
    const now = {
      permissions: Prisma.DbNull,
      updatedAt: new Date(),
      version: { increment: 1 },
    };
    // Demote first: the index allows one owner at a time, never two.
    const demoted = await tx.membership.updateMany({
      data: { ...now, role: "MANAGER" },
      where: {
        businessId,
        id: transfer.fromMembershipId,
        role: "OWNER",
        status: "ACTIVE",
      },
    });
    const promoted = await tx.membership.updateMany({
      data: { ...now, role: "OWNER" },
      where: { businessId, id: transfer.toMembershipId, status: "ACTIVE" },
    });
    if (demoted.count !== 1 || promoted.count !== 1)
      throw new AppError("CONFLICT", "a party to the transfer has changed");
    await appendEvent(tx, {
      aggregateId: businessId,
      aggregateType: "business",
      payload: { businessId, transferId: transfer.id },
      type: "ownership.transferred",
    });
    await writeAudit(tx, {
      action: "ownership.transferred",
      actor: { id: reviewer.operatorId, type: "OPERATOR" },
      after: { owner: transfer.toMembershipId },
      before: { owner: transfer.fromMembershipId },
      realm: "CONSOLE",
      resource: { id: businessId, type: "business" },
    });
  });
}
