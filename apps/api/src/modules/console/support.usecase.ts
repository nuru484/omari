import {
  AppError,
  localPhone,
  type SupportQueueRow,
  type SupportTopic,
} from "@omari/core";

import { appendEvent } from "../../platform/outbox";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/** What businesses have written to Omari: those waiting oldest first, or the latest answered. */
export const supportQueue = (
  operator: OperatorContext,
  answered: boolean,
): Promise<{ more: boolean; requests: SupportQueueRow[] }> =>
  withOperatorScope(operator, { permission: "merchant.read" }, async (tx) => {
    const rows = await tx.supportRequest.findMany({
      include: {
        membership: {
          select: {
            business: { select: { name: true } },
            name: true,
            person: { select: { phone: true } },
          },
        },
      },
      orderBy: answered ? { repliedAt: "desc" } : { createdAt: "asc" },
      take: 51,
      where: { repliedAt: answered ? { not: null } : null },
    });
    return {
      more: rows.length > 50,
      requests: rows.slice(0, 50).map((row) => ({
        businessId: row.businessId,
        businessName: row.membership.business.name,
        createdAt: row.createdAt.toISOString(),
        from: row.membership.name ?? localPhone(row.membership.person.phone),
        id: row.id,
        message: row.message,
        phone: localPhone(row.membership.person.phone),
        repliedAt: row.repliedAt?.toISOString() ?? null,
        reply: row.reply,
        topic: row.topic as SupportTopic,
      })),
    };
  });

/** Answers one, once. The business reads it under Support. */
export const answerSupport = (
  operator: OperatorContext,
  businessId: string,
  id: string,
  reply: string,
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "merchant.read" },
    async (tx) => {
      const { count } = await tx.supportRequest.updateMany({
        data: { repliedAt: new Date(), repliedBy: operator.id, reply },
        where: { businessId, id, repliedAt: null },
      });
      if (count === 0)
        throw new AppError("CONFLICT", "no such request is waiting");
      const { membershipId } = await tx.supportRequest.findUniqueOrThrow({
        select: { membershipId: true },
        where: { businessId_id: { businessId, id } },
      });
      await appendEvent(tx, {
        aggregateId: id,
        aggregateType: "support_request",
        payload: { businessId, membershipId },
        type: "support.answered",
      });
      await auditAs(tx, operator, {
        action: "support.answered",
        resource: { id, type: "support_request" },
      });
    },
  );
