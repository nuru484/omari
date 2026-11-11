import {
  AppError,
  newId,
  type SmsPackInput,
  type SmsPackRow,
} from "@omari/core";

import { addCredits } from "../messaging";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/*
 * SMS credits in the console (design 7.21): the packs Omari sells, which
 * are data, and credits a person at Omari gives a business, with a reason.
 */

/** Every pack, the ones no longer sold too, in the order they are shown. */
export const smsPacks = (operator: OperatorContext): Promise<SmsPackRow[]> =>
  withOperatorScope(operator, { permission: "plan.manage" }, async (tx) =>
    (
      await tx.smsCreditPack.findMany({
        orderBy: [{ position: "asc" }, { id: "asc" }],
        take: 100,
      })
    ).map((pack) => ({
      active: pack.active,
      credits: pack.credits,
      id: pack.id,
      name: pack.name,
      position: pack.position,
      price: pack.price.toString(),
    })),
  );

/**
 * Adds a pack, or changes one. A purchase already started keeps the price
 * and credits it was started at: a change reaches only what is bought next.
 */
export const saveSmsPack = (
  operator: OperatorContext,
  id: null | string,
  input: SmsPackInput,
): Promise<{ id: string }> =>
  withOperatorScope(operator, { permission: "plan.manage" }, async (tx) => {
    const packId = id ?? newId();
    const before = id
      ? await tx.smsCreditPack.findUnique({ where: { id } })
      : null;
    if (id && !before) throw new AppError("NOT_FOUND", "no such pack");
    const data = { ...input, updatedAt: new Date() };
    if (before) await tx.smsCreditPack.update({ data, where: { id: packId } });
    else await tx.smsCreditPack.create({ data: { ...data, id: packId } });
    await auditAs(tx, operator, {
      action: before ? "sms_pack.changed" : "sms_pack.added",
      after: { ...input, price: input.price.toString() },
      ...(before
        ? {
            before: {
              active: before.active,
              credits: before.credits,
              name: before.name,
              price: before.price.toString(),
            },
          }
        : {}),
      resource: { id: packId, type: "sms_credit_pack" },
    });
    return { id: packId };
  });

/** Gives a business credits: a plan's allowance, or to put something right. */
export const grantSmsCredits = (
  operator: OperatorContext,
  businessId: string,
  grant: { credits: number; reason: string },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "plan.manage" },
    async (tx) => {
      const business = await tx.business.count({ where: { id: businessId } });
      if (business === 0) throw new AppError("NOT_FOUND", "no such business");
      await addCredits(tx, "GRANT", {
        actorId: operator.id,
        businessId,
        credits: BigInt(grant.credits),
        note: grant.reason,
      });
      await auditAs(tx, operator, {
        action: "sms_credits.granted",
        after: { credits: grant.credits },
        reason: grant.reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );
