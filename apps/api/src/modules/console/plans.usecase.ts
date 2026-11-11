import { AppError, newId, type PlanInput, type PlanRow } from "@omari/core";

import { planOf } from "../plans";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/*
 * Plans in the console (design 7.25, build plan 8.1): data the client sets
 * (OPEN-1), and which plan a business is on.
 */

const plain = (plan: {
  active: boolean;
  feeBasisPoints: number;
  isDefault: boolean;
  maxBranches: null | number;
  maxDevices: null | number;
  maxStaff: null | number;
  name: string;
  price: bigint;
  smsAllowance: number;
}) => ({
  active: plan.active,
  feeBasisPoints: plan.feeBasisPoints,
  isDefault: plan.isDefault,
  maxBranches: plan.maxBranches,
  maxDevices: plan.maxDevices,
  maxStaff: plan.maxStaff,
  name: plan.name,
  price: plan.price.toString(),
  smsAllowance: plan.smsAllowance,
});

/** Every plan, the ones no longer offered too, with how many businesses are on each. */
export const listPlans = (operator: OperatorContext): Promise<PlanRow[]> =>
  withOperatorScope(operator, { permission: "plan.manage" }, async (tx) =>
    (
      await tx.plan.findMany({
        include: { _count: { select: { subscriptions: true } } },
        orderBy: [{ position: "asc" }, { id: "asc" }],
        take: 100,
      })
    ).map(({ _count, ...plan }) => ({
      ...plain(plan),
      businesses: _count.subscriptions,
      id: plan.id,
      position: plan.position,
    })),
  );

/**
 * Adds a plan, or changes one. A change reaches every business on it, but
 * a mobile money payment already started keeps its fee. Making a plan the
 * default is the only way to stop another being it, so there is always one.
 */
export const savePlan = (
  operator: OperatorContext,
  id: null | string,
  input: PlanInput,
): Promise<{ id: string }> =>
  withOperatorScope(operator, { permission: "plan.manage" }, async (tx) => {
    const planId = id ?? newId();
    const before = id ? await tx.plan.findUnique({ where: { id } }) : null;
    if (id && !before) throw new AppError("NOT_FOUND", "no such plan");
    if (before?.isDefault && !input.isDefault)
      throw new AppError(
        "CONFLICT",
        "make another plan the one new businesses start on instead",
      );
    if (input.isDefault && !input.active)
      throw new AppError(
        "VALIDATION_FAILED",
        "the plan new businesses start on must be offered",
      );
    if (input.isDefault)
      await tx.plan.updateMany({
        data: { isDefault: false, updatedAt: new Date() },
        where: { id: { not: planId }, isDefault: true },
      });
    const data = { ...input, updatedAt: new Date() };
    if (before) await tx.plan.update({ data, where: { id: planId } });
    else await tx.plan.create({ data: { ...data, id: planId } });
    await auditAs(tx, operator, {
      action: before ? "plan.changed" : "plan.added",
      after: plain({ ...input }),
      ...(before ? { before: plain(before) } : {}),
      resource: { id: planId, type: "plan" },
    });
    return { id: planId };
  });

/**
 * Moves a business to another plan that is offered, saying why. Its limits
 * hold from now on; what it already has above them stays.
 */
export const moveToPlan = (
  operator: OperatorContext,
  businessId: string,
  change: { planId: string; reason: string },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "plan.manage" },
    async (tx) => {
      if ((await tx.business.count({ where: { id: businessId } })) === 0)
        throw new AppError("NOT_FOUND", "no such business");
      const plan = await tx.plan.findUnique({
        select: { active: true, name: true },
        where: { id: change.planId },
      });
      if (!plan) throw new AppError("NOT_FOUND", "no such plan");
      if (!plan.active) throw new AppError("CONFLICT", "plan is not offered");
      const before = await planOf(tx, businessId);
      await tx.subscription.upsert({
        create: { businessId, planId: change.planId },
        update: { planId: change.planId, updatedAt: new Date() },
        where: { businessId },
      });
      await auditAs(tx, operator, {
        action: "plan.business_moved",
        after: { plan: plan.name },
        before: { plan: before.name },
        reason: change.reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );
