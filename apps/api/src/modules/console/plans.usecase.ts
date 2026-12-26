import { AppError, newId, type PlanInput, type PlanRow } from "@omari/core";

import {
  giveTime,
  grantAllowances,
  planOf,
  recordPayment,
  settleOwnAllowance,
} from "../plans";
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
export async function savePlan(
  operator: OperatorContext,
  id: null | string,
  input: PlanInput,
): Promise<{ id: string }> {
  const saved = await writePlan(operator, id, input);
  // Its businesses have the new number of texts now, not next month.
  await grantAllowances({ planId: saved.id });
  return saved;
}

const writePlan = (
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
      // An invoice raised at the old plan's price is no longer owed; the
      // next is raised at the new one's.
      await tx.platformCharge.updateMany({
        data: { status: "CANCELLED" },
        where: { businessId, kind: "SUBSCRIPTION", status: "OPEN" },
      });
      await tx.subscription.upsert({
        create: { businessId, planId: change.planId },
        update: { planId: change.planId, updatedAt: new Date() },
        where: { businessId },
      });
      await settleOwnAllowance(tx, businessId);
      await auditAs(tx, operator, {
        action: "plan.business_moved",
        after: { plan: plan.name },
        before: { plan: before.name },
        reason: change.reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );

/**
 * Sets how many texts a month one business has, whatever its plan says, or
 * puts it back on the plan's number, saying why. It counts from now.
 */
export const setSmsAllowance = (
  operator: OperatorContext,
  businessId: string,
  change: { allowance: null | number; reason: string },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "plan.manage" },
    async (tx) => {
      if ((await tx.business.count({ where: { id: businessId } })) === 0)
        throw new AppError("NOT_FOUND", "no such business");
      const before = await planOf(tx, businessId);
      await tx.subscription.upsert({
        create: {
          businessId,
          planId: before.id,
          smsAllowance: change.allowance,
        },
        update: { smsAllowance: change.allowance, updatedAt: new Date() },
        where: { businessId },
      });
      await settleOwnAllowance(tx, businessId);
      const after = await planOf(tx, businessId);
      await auditAs(tx, operator, {
        action: "sms_allowance.changed",
        after: { textsAMonth: after.smsAllowance },
        before: { textsAMonth: before.smsAllowance },
        reason: change.reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );

/** Records a month the business paid some other way, saying how. */
export const recordSubscriptionPayment = (
  operator: OperatorContext,
  businessId: string,
  input: { reason: string },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "plan.manage" },
    async (tx) => {
      if ((await tx.business.count({ where: { id: businessId } })) === 0)
        throw new AppError("NOT_FOUND", "no such business");
      await recordPayment(tx, businessId, new Date(), {
        operatorId: operator.id,
        reason: input.reason,
      });
    },
  );

/** Gives a business days of its plan, saying why. */
export const giveSubscriptionTime = (
  operator: OperatorContext,
  businessId: string,
  input: { days: number; reason: string },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "plan.manage" },
    async (tx) => {
      if ((await tx.business.count({ where: { id: businessId } })) === 0)
        throw new AppError("NOT_FOUND", "no such business");
      await giveTime(tx, businessId, input.days, new Date(), {
        operatorId: operator.id,
        reason: input.reason,
      });
    },
  );
