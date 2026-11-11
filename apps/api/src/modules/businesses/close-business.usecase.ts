import { AppError } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { withActor } from "../../platform/authz";
import { type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { moveBusiness } from "./records";

/**
 * Closes a business inside a transaction already scoped to it: the status
 * moves to CLOSED for good, every phone loses its registration (so the same
 * phone can serve another business), and open offers and a waiting change
 * of owner end. Nothing is deleted: sales, stock, documents and the audit
 * trail stay for as long as design Appendix B keeps them.
 *
 * ponytail: money in flight (a payment not yet paid out, a refund under
 * way) will hold a closure open once settlement exists (Phase 4).
 */
export async function closeIn(
  tx: Tx,
  who: { personId: string; via: "APP" | "WEB" },
  businessId: string,
): Promise<void> {
  const from = await moveBusiness(tx, businessId, "CLOSED");
  const ended = { decidedAt: new Date(), status: "CANCELLED" } as const;
  const open = { businessId, status: "PENDING" } as const;
  const phones = await tx.device.updateMany({
    data: { status: "REVOKED" },
    where: { businessId, status: { not: "REVOKED" } },
  });
  const offers = await tx.invitation.updateMany({ data: ended, where: open });
  // Nothing more is owed to Omari, and nothing more is raised.
  await tx.subscription.updateMany({
    data: { status: "CANCELLED", updatedAt: new Date() },
    where: { businessId },
  });
  await tx.platformCharge.updateMany({
    data: { status: "CANCELLED" },
    where: { businessId, kind: "SUBSCRIPTION", status: "OPEN" },
  });
  await tx.ownershipTransfer.updateMany({ data: ended, where: open });
  await appendEvent(tx, {
    aggregateId: businessId,
    aggregateType: "business",
    payload: { businessId },
    type: "business.closed",
  });
  await writeAudit(tx, {
    action: "business.closed",
    actor: { id: who.personId, type: "PERSON" },
    after: {
      offersCancelled: offers.count,
      phonesRevoked: phones.count,
      status: "CLOSED",
    },
    before: { status: from },
    realm: who.via,
    resource: { id: businessId, type: "business" },
  });
}

/**
 * The Owner closes their business, or withdraws its application (design
 * 4.6, 11.5). Asking again changes nothing. A suspended business is the
 * platform's to release first, and a declined one is already at its end.
 */
export const closeBusiness = (
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
): Promise<void> =>
  withActor(session, businessId, "business.close", async (tx, actor) => {
    if (actor.businessStatus === "CLOSED") return;
    if (actor.businessStatus === "SUSPENDED")
      throw new AppError("BUSINESS_SUSPENDED");
    await closeIn(tx, actor, businessId);
  });
