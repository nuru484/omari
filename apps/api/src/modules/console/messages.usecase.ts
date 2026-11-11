import { AppError, newId } from "@omari/core";

import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/*
 * What a person at Omari may do about a business's messages to customers
 * (design 7.20): stop them and free them again, with a reason the
 * business reads, and keep a record of a complaint.
 */

/** Stops a business's messages, or frees them. What is under way waits; nothing is lost. */
export const pauseMessages = (
  operator: OperatorContext,
  businessId: string,
  input: { paused: boolean; reason: string },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "merchant.suspend" },
    async (tx) => {
      if ((await tx.business.count({ where: { id: businessId } })) === 0)
        throw new AppError("NOT_FOUND", "no such business");
      const before = await tx.businessSettings.findUnique({
        select: { smsPausedAt: true },
        where: { businessId },
      });
      const data = input.paused
        ? { smsPausedAt: new Date(), smsPausedReason: input.reason }
        : { smsPausedAt: null, smsPausedReason: null };
      await tx.businessSettings.upsert({
        create: { ...data, businessId },
        update: data,
        where: { businessId },
      });
      await auditAs(tx, operator, {
        action: input.paused ? "messages.paused" : "messages.resumed",
        after: { paused: input.paused },
        before: { paused: Boolean(before?.smsPausedAt) },
        reason: input.reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );

/** Keeps a complaint about a business's messages, as it was heard. */
export const recordComplaint = (
  operator: OperatorContext,
  businessId: string,
  note: string,
): Promise<{ id: string }> =>
  withOperatorScope(
    operator,
    { businessId, permission: "merchant.suspend" },
    async (tx) => {
      if ((await tx.business.count({ where: { id: businessId } })) === 0)
        throw new AppError("NOT_FOUND", "no such business");
      const id = newId();
      await tx.smsComplaint.create({
        data: { businessId, id, note, recordedBy: operator.id },
      });
      // The words stay on the complaint: a business reads its audit trail.
      await auditAs(tx, operator, {
        action: "sms_complaint.recorded",
        resource: { id, type: "sms_complaint" },
      });
      return { id };
    },
  );
