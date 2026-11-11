import { AppError } from "@omari/core";

import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/**
 * Locks a person's sign-in, or lifts the lock (runbook 7). It is for the
 * moment someone else may hold a person's number: a password and a texted
 * code then prove nothing, so every session the person has is ended and
 * none can start, on any phone or browser, until an operator who has
 * proven the person again lifts it. Their old phones and browsers must
 * prove themselves again afterwards.
 *
 * The person is found through a business they work at, and the reason is
 * kept in that business's audit trail, where its owner reads it. Doing
 * either twice changes nothing.
 */
export const setPersonLocked = (
  operator: OperatorContext,
  businessId: string,
  personId: string,
  locked: boolean,
  reason: string,
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "merchant.suspend" },
    async (tx) => {
      const member = await tx.membership.count({
        where: { businessId, personId },
      });
      if (member === 0)
        throw new AppError("NOT_FOUND", "nobody of this business");
      const now = new Date();
      const changed = await tx.person.updateMany({
        data: locked
          ? { lockedAt: now, lockedBy: operator.id, lockedReason: reason }
          : { lockedAt: null, lockedBy: null, lockedReason: null },
        where: { id: personId, lockedAt: locked ? null : { not: null } },
      });
      if (changed.count === 0) return;
      if (locked) {
        const end = {
          data: { revokedAt: now, revokedReason: "LOCKED" },
          where: { personId, revokedAt: null },
        };
        await tx.deviceSession.updateMany(end);
        await tx.webSession.updateMany(end);
      }
      await auditAs(tx, operator, {
        action: locked ? "person.locked" : "person.unlocked",
        reason,
        resource: { id: personId, type: "person" },
      });
    },
  );
