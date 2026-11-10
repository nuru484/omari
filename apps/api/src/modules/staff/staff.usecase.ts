import {
  AppError,
  canManageRole,
  type MemberRole,
  type MembershipStatus,
  scopeIsValid,
  type StaffView,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, requireApproved, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";

export interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const MEMBER = {
  allBranches: true,
  branches: { select: { branchId: true } },
  id: true,
  name: true,
  person: { select: { phone: true } },
  personId: true,
  pinVerifier: true,
  role: true,
  status: true,
} as const;

interface MemberRow {
  allBranches: boolean;
  branches: { branchId: string }[];
  id: string;
  name: null | string;
  person: { phone: string };
  personId: string;
  pinVerifier: null | string;
  role: MemberRole;
  status: MembershipStatus;
}

const toView = (row: MemberRow): StaffView => ({
  allBranches: row.allBranches,
  branchIds: row.branches.map(({ branchId }) => branchId),
  hasPin: row.pinVerifier !== null,
  id: row.id,
  name: row.name,
  phone: row.person.phone,
  role: row.role,
  status: row.status,
});

/** A member of the business who has not left it, or NOT_FOUND. */
export async function readMember(
  tx: Tx,
  businessId: string,
  id: string,
): Promise<MemberRow> {
  const member = await tx.membership.findUnique({
    select: MEMBER,
    where: { businessId_id: { businessId, id } },
  });
  if (!member || member.status === "REMOVED")
    throw new AppError("NOT_FOUND", "no such member");
  return member;
}

/**
 * Refuses unless the actor may manage this member: never themselves, never
 * the Owner, and a Manager only Cashiers and Stock keepers (design 2.2).
 */
export function requireManageable(actor: Actor, target: MemberRow): void {
  if (target.id === actor.membershipId)
    throw new AppError("FORBIDDEN", "cannot manage oneself");
  if (!canManageRole(actor.role, target.role))
    throw new AppError(
      "FORBIDDEN",
      `${actor.role} cannot manage ${target.role}`,
    );
}

/** The named branches must be this business's open ones, and within the actor's own. */
export async function requireScope(
  tx: Tx,
  actor: Actor,
  scope: { allBranches: boolean; branchIds: readonly string[] },
): Promise<string[]> {
  if (!scopeIsValid(scope))
    throw new AppError("VALIDATION_FAILED", "name at least one branch");
  if (scope.allBranches) {
    if (actor.branches !== "ALL")
      throw new AppError("FORBIDDEN", "cannot grant branches one lacks");
    return [];
  }
  const ids = [...new Set(scope.branchIds)];
  const open = await tx.branch.count({
    where: { businessId: actor.businessId, id: { in: ids }, status: "OPEN" },
  });
  if (open !== ids.length)
    throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
  if (
    actor.branches !== "ALL" &&
    !ids.every((id) => actor.branches.includes(id))
  )
    throw new AppError("FORBIDDEN", "cannot grant branches one lacks");
  return ids;
}

/**
 * The people of a business who have not left it, 100 at a time in the
 * order they joined; `after` is the last id of the page before.
 */
export const listStaff = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<{ next: null | string; staff: StaffView[] }> =>
  withActor(session, businessId, "staff.manage", async (tx) => {
    const rows = await tx.membership.findMany({
      orderBy: { id: "asc" },
      select: MEMBER,
      take: 101,
      where: {
        businessId,
        status: { not: "REMOVED" },
        ...(after ? { id: { gt: after } } : {}),
      },
    });
    const page = rows.slice(0, 100);
    return {
      next: rows.length > 100 ? (page.at(-1)?.id ?? null) : null,
      staff: page.map(toView),
    };
  });

/**
 * Changes a member's name, role or branches. Making someone a Manager is a
 * sensitive change and needs a fresh code (design 6.2).
 */
export const updateStaff = (
  session: { steppedUp: boolean } & Session,
  businessId: string,
  membershipId: string,
  change: {
    allBranches: boolean;
    branchIds: readonly string[];
    name: string;
    role: Exclude<MemberRole, "OWNER">;
  },
): Promise<StaffView> =>
  withActor(session, businessId, "staff.manage", async (tx, actor) => {
    requireApproved(actor);
    const before = await readMember(tx, businessId, membershipId);
    requireManageable(actor, before);
    if (!canManageRole(actor.role, change.role))
      throw new AppError("FORBIDDEN", `cannot grant ${change.role}`);
    if (
      change.role === "MANAGER" &&
      before.role !== "MANAGER" &&
      !session.steppedUp
    )
      throw new AppError("STEP_UP_REQUIRED");
    const branchIds = await requireScope(tx, actor, change);
    await tx.membershipBranch.deleteMany({
      where: { businessId, membershipId },
    });
    await tx.membershipBranch.createMany({
      data: branchIds.map((branchId) => ({
        branchId,
        businessId,
        membershipId,
      })),
    });
    await tx.membership.update({
      data: {
        allBranches: change.allBranches,
        name: change.name,
        role: change.role,
        updatedAt: new Date(),
        version: { increment: 1 },
      },
      where: { businessId_id: { businessId, id: membershipId } },
    });
    await writeAudit(tx, {
      action: "staff.changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        allBranches: change.allBranches,
        branchIds,
        name: change.name,
        role: change.role,
      },
      before: {
        allBranches: before.allBranches,
        branchIds: before.branches.map(({ branchId }) => branchId),
        name: before.name,
        role: before.role,
      },
      realm: actor.via,
      resource: { id: membershipId, type: "membership" },
    });
    return toView(await readMember(tx, businessId, membershipId));
  });

/**
 * Suspends, reinstates or removes a member. A suspended or removed member
 * can do nothing at their next contact, on any phone; a removed one also
 * loses their PIN, and their row stays because sales name who made them.
 */
export const setStanding = (
  session: Session,
  businessId: string,
  membershipId: string,
  status: MembershipStatus,
): Promise<void> =>
  withActor(session, businessId, "staff.manage", async (tx, actor) => {
    requireApproved(actor);
    const before = await readMember(tx, businessId, membershipId);
    requireManageable(actor, before);
    if (before.status === status) return;
    await tx.membership.update({
      data: {
        status,
        updatedAt: new Date(),
        version: { increment: 1 },
        ...(status === "REMOVED" ? { pinSalt: null, pinVerifier: null } : {}),
      },
      where: { businessId_id: { businessId, id: membershipId } },
    });
    await writeAudit(tx, {
      action: `staff.${status.toLowerCase()}`,
      actor: { id: actor.personId, type: "PERSON" },
      after: { status },
      before: { status: before.status },
      realm: actor.via,
      resource: { id: membershipId, type: "membership" },
    });
  });
