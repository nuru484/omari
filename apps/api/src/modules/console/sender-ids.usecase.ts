import {
  AppError,
  type SenderIdDecision,
  type SenderIdQueueRow,
} from "@omari/core";

import { auditAs, type OperatorContext, withOperatorScope } from "./operator";
import { appendEvent } from "../../platform/outbox";

/**
 * The sender names businesses have asked for, oldest first, 50 at a time
 * (design 7.20). A person at Omari registers a name with the SMS providers
 * before approving it here: the networks refuse a name they do not know.
 */
export const senderIdQueue = (
  operator: OperatorContext,
): Promise<{ more: boolean; queue: SenderIdQueueRow[] }> =>
  withOperatorScope(operator, { permission: "sender.review" }, async (tx) => {
    const rows = await tx.senderId.findMany({
      orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      select: {
        business: {
          select: {
            name: true,
            senderIds: {
              select: { name: true },
              where: { status: "APPROVED" },
            },
          },
        },
        businessId: true,
        id: true,
        name: true,
        requestedAt: true,
      },
      take: 51,
      where: { status: "REQUESTED" },
    });
    return {
      more: rows.length > 50,
      queue: rows.slice(0, 50).map((row) => ({
        businessId: row.businessId,
        businessName: row.business.name,
        id: row.id,
        inUse: row.business.senderIds[0]?.name ?? null,
        name: row.name,
        requestedAt: row.requestedAt.toISOString(),
      })),
    };
  });

/**
 * Approves a sender name, which puts it in use in place of any the business
 * had, or refuses it with a reason the business reads. Decided once.
 */
export const decideSenderId = (
  operator: OperatorContext,
  businessId: string,
  id: string,
  decision: SenderIdDecision,
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "sender.review" },
    async (tx) => {
      const now = new Date();
      // The claim: of two operators deciding at once, one does.
      const claimed = await tx.senderId.updateMany({
        data: {
          decidedAt: now,
          decidedBy: operator.id,
          reason: decision.approve ? null : decision.reason,
          // A name being approved waits a moment as refused-or-retired
          // would not: it is set in use below, after the old one gives way.
          status: decision.approve ? "RETIRED" : "REJECTED",
        },
        where: { businessId, id, status: "REQUESTED" },
      });
      if (claimed.count === 0)
        throw new AppError("CONFLICT", "that request is not waiting");
      if (decision.approve) {
        await tx.senderId.updateMany({
          data: { status: "RETIRED" },
          where: { businessId, id: { not: id }, status: "APPROVED" },
        });
        await tx.senderId.updateMany({
          data: { status: "APPROVED" },
          where: { businessId, id },
        });
      }
      const row = await tx.senderId.findUniqueOrThrow({
        select: { name: true },
        where: { businessId_id: { businessId, id } },
      });
      await appendEvent(tx, {
        aggregateId: id,
        aggregateType: "sender_id",
        payload: { businessId },
        type: decision.approve ? "sender_id.approved" : "sender_id.rejected",
      });
      await auditAs(tx, operator, {
        action: decision.approve ? "sender_id.approved" : "sender_id.rejected",
        after: { name: row.name },
        ...(decision.reason ? { reason: decision.reason } : {}),
        resource: { id, type: "sender_id" },
      });
    },
  );
