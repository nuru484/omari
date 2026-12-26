import { AppError } from "@omari/core";

import type { Tx } from "../../platform/db";

/*
 * Plans (design 7.25, build plan 8.1): what a business may do on the plan
 * it is on, read in the transaction that does it.
 */

export interface PlanTerms {
  feeBasisPoints: number;
  id: string;
  maxBranches: null | number;
  maxDevices: null | number;
  maxStaff: null | number;
  name: string;
  smsAllowance: number;
}

const TERMS = {
  feeBasisPoints: true,
  id: true,
  maxBranches: true,
  maxDevices: true,
  maxStaff: true,
  name: true,
  smsAllowance: true,
} as const;

/**
 * The plan a business is on: its own, or else the one new businesses start
 * on, with the monthly texts agreed for it alone where there are any.
 */
export async function planOf(tx: Tx, businessId: string): Promise<PlanTerms> {
  const own = await tx.subscription.findUnique({
    select: { plan: { select: TERMS }, smsAllowance: true },
    where: { businessId },
  });
  if (!own)
    return tx.plan.findFirstOrThrow({
      select: TERMS,
      where: { isDefault: true },
    });
  return {
    ...own.plan,
    smsAllowance: own.smsAllowance ?? own.plan.smsAllowance,
  };
}

/**
 * What a plan bounds. Staff are the people besides the owner: an
 * invitation still open holds a place, and joining is counted again, for a
 * plan made smaller since the invitation was sent.
 */
export type Room = "branch" | "invitation" | "member" | "phone";

const count = (tx: Tx, businessId: string, what: Room): Promise<number> => {
  switch (what) {
    case "branch":
      return tx.branch.count({ where: { businessId, status: "OPEN" } });
    case "phone":
      return tx.device.count({ where: { businessId, status: "ACTIVE" } });
    case "member":
      return tx.membership.count({
        where: {
          businessId,
          role: { not: "OWNER" },
          status: { not: "REMOVED" },
        },
      });
    case "invitation":
      // One after the other: a transaction is one connection.
      return count(tx, businessId, "member").then(async (members) => {
        const open = await tx.invitation.count({
          where: {
            businessId,
            expiresAt: { gt: new Date() },
            status: "PENDING",
          },
        });
        return members + open;
      });
  }
};

/**
 * Refuses one more of what the plan bounds when it has no room left. Two
 * requests for the last place take turns, so the second counts the first.
 */
export async function requireRoom(
  tx: Tx,
  businessId: string,
  what: Room,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`plan:${businessId}`}, 0))`;
  const plan = await planOf(tx, businessId);
  const limit =
    what === "branch"
      ? plan.maxBranches
      : what === "phone"
        ? plan.maxDevices
        : plan.maxStaff;
  if (limit === null || (await count(tx, businessId, what)) < limit) return;
  throw new AppError(
    what === "branch"
      ? "PLAN_LIMIT_BRANCHES"
      : what === "phone"
        ? "PLAN_LIMIT_PHONES"
        : "PLAN_LIMIT_STAFF",
    `${plan.name} allows ${String(limit)}`,
  );
}
