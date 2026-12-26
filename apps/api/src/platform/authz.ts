import {
  accessOf,
  AppError,
  type BusinessStanding,
  businessStanding,
  type BusinessStatus,
  can,
  type MemberRole,
  type Permission,
} from "@omari/core";

import { type Tx, withTenant } from "./db";

export type { Permission };

/** A signed-in person acting inside one business they belong to. */
export interface Actor {
  /** The branches they work in: every branch, or the ones named. */
  branches: "ALL" | readonly string[];
  businessId: string;
  /** Whether the business may trade now, and if not, why (design 7.2). */
  businessStanding: BusinessStanding;
  businessStatus: BusinessStatus;
  membershipId: string;
  permissions: readonly Permission[];
  personId: string;
  role: MemberRole;
  via: "APP" | "WEB";
}

/**
 * Sending verification details is open to a business that has stopped for
 * want of them, and so is giving up: an application can be withdrawn.
 */
const BEFORE_APPROVAL = new Set<Permission>([
  "business.close",
  "business.onboard",
]);

/**
 * Fails closed (design 6.3): the actor must hold the permission, the
 * thing acted on must belong to the actor's business and, when it sits in a
 * branch, to one of the actor's branches, and the business must not be
 * closed. A business that may not trade keeps its permissions here, so it
 * reads its records; the use cases that change things ask `requireTrading`
 * as well (design 2.3).
 */
export function authorize(
  actor: Actor,
  permission: Permission,
  resource: { branchId?: string; businessId: string },
): void {
  const refuse = (why: string) =>
    new AppError("FORBIDDEN", `${permission}: ${why}`);
  if (resource.businessId !== actor.businessId) throw refuse("other business");
  if (!can(actor, permission)) throw refuse(`${actor.role} lacks it`);
  if (
    resource.branchId !== undefined &&
    actor.branches !== "ALL" &&
    !actor.branches.includes(resource.branchId)
  )
    throw refuse("outside the member's branches");
  if (!BEFORE_APPROVAL.has(permission) && actor.businessStanding === "CLOSED")
    throw new AppError("BUSINESS_NOT_APPROVED");
}

/** Why a business that may not trade is refused, or nothing when it may. */
export function refuseUnlessTrading(standing: BusinessStanding): void {
  if (standing === "OPEN") return;
  throw new AppError(
    standing === "SUSPENDED"
      ? "BUSINESS_SUSPENDED"
      : standing === "VERIFY"
        ? "VERIFICATION_DUE"
        : "BUSINESS_NOT_APPROVED",
  );
}

/**
 * A business trades from the day it signs up (design 7.2). One that is
 * suspended, rejected, or past its days of grace with no verification
 * details sent reads its records and changes nothing (design 2.3).
 */
export function requireTrading(actor: Actor): void {
  refuseUnlessTrading(actor.businessStanding);
}

/** What a read must bring for `permissionsIn` to work out what a member may do. */
export const ACCESS = {
  business: { select: { rolePermissions: true } },
  permissions: true,
  role: true,
} as const;

/** What a member may do, from their row and their business's. */
export const permissionsIn = (row: {
  business: { rolePermissions: unknown };
  permissions: unknown;
  role: MemberRole;
}): Permission[] =>
  accessOf(row.role, row.business.rolePermissions, row.permissions);

/** The member a person is in a business, read in a transaction scoped to it. */
export async function actorIn(
  tx: Tx,
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
): Promise<Actor> {
  const membership = await tx.membership.findUnique({
    select: {
      allBranches: true,
      branches: { select: { branchId: true } },
      business: {
        select: {
          rolePermissions: true,
          status: true,
          verificationDueAt: true,
        },
      },
      id: true,
      permissions: true,
      role: true,
      status: true,
    },
    where: { businessId_personId: { businessId, personId: session.personId } },
  });
  // Someone who is not a member, or no longer one, is told the business
  // does not exist.
  if (!membership || membership.status === "REMOVED")
    throw new AppError("NOT_FOUND", "not a member");
  if (membership.status === "SUSPENDED")
    throw new AppError("FORBIDDEN", "membership is suspended");
  return {
    branches:
      membership.allBranches || membership.role === "OWNER"
        ? "ALL"
        : membership.branches.map(({ branchId }) => branchId),
    businessId,
    businessStanding: businessStanding(
      membership.business.status,
      membership.business.verificationDueAt,
    ),
    businessStatus: membership.business.status,
    membershipId: membership.id,
    permissions: permissionsIn(membership),
    personId: session.personId,
    role: membership.role,
    via: session.via,
  };
}

/**
 * Runs a use case as a member of a business: one transaction scoped to the
 * business and the person, the membership read inside it, and the
 * permission checked before any work.
 */
export function withActor<T>(
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
  permission: Permission,
  work: (tx: Tx, actor: Actor) => Promise<T>,
  /** A longer limit for a use case that writes thousands of rows at once. */
  timeoutMs?: number,
): Promise<T> {
  return withTenant(
    businessId,
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.person_id', ${session.personId}, true)`;
      const actor = await actorIn(tx, session, businessId);
      authorize(actor, permission, { businessId });
      return work(tx, actor);
    },
    undefined,
    timeoutMs,
  );
}
