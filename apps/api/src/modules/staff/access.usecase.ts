import {
  accessOf,
  AppError,
  beyond,
  MEMBER_ROLES,
  type Permission,
  type RoleAccess,
  type RoleView,
  type StaffRole,
  type StaffView,
  tidyAccess,
  usualAccess,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { readMember, type Session, toView } from "./staff.usecase";

type Stepped = { steppedUp: boolean } & Session;

const rolesOf = async (tx: Tx, businessId: string): Promise<RoleAccess> =>
  ((
    await tx.business.findUniqueOrThrow({
      select: { rolePermissions: true },
      where: { id: businessId },
    })
  ).rolePermissions ?? {}) as RoleAccess;

/** Each role in a business: what it allows there, and how many hold it. */
async function readRoles(tx: Tx, businessId: string): Promise<RoleView[]> {
  const changed = await rolesOf(tx, businessId);
  const counted = await tx.membership.groupBy({
    _count: true,
    by: ["role"],
    where: { businessId, status: { not: "REMOVED" } },
  });
  return MEMBER_ROLES.map((role) => ({
    changed: role !== "OWNER" && changed[role] !== undefined,
    members: counted.find((one) => one.role === role)?._count ?? 0,
    permissions: accessOf(role, changed, null),
    role,
  }));
}

export const listRoles = (
  session: Session,
  businessId: string,
): Promise<RoleView[]> =>
  withActor(session, businessId, "access.manage", (tx) =>
    readRoles(tx, businessId),
  );

/** Giving more than a role usually has is as sensitive as making a Manager. */
function requireSureOf(
  session: Stepped,
  role: StaffRole,
  before: readonly Permission[],
  after: readonly Permission[],
): void {
  if (
    !session.steppedUp &&
    beyond(beyond(after, before), usualAccess(role)).length > 0
  )
    throw new AppError("STEP_UP_REQUIRED");
}

const audited = (
  tx: Tx,
  actor: Actor,
  resource: { id: string; type: string },
  action: string,
  what: {
    after: readonly Permission[];
    before: readonly Permission[];
    role: StaffRole;
    usual: boolean;
  },
) =>
  writeAudit(tx, {
    action,
    actor: { id: actor.personId, type: "PERSON" },
    after: {
      given: beyond(what.after, what.before),
      role: what.role,
      taken: beyond(what.before, what.after),
      usual: what.usual,
    },
    realm: actor.via,
    resource,
  });

/**
 * Says what a role allows in this business; null goes back to the usual.
 * It holds from each member's next request, on the web and on their phone.
 */
export const setRoleAccess = (
  session: Stepped,
  businessId: string,
  role: StaffRole,
  permissions: null | readonly Permission[],
): Promise<RoleView[]> =>
  withActor(session, businessId, "access.manage", async (tx, actor) => {
    requireTrading(actor);
    // Two changes at once take turns, so neither is lost.
    await tx.$queryRaw`SELECT 1 FROM business WHERE id = ${businessId}::uuid FOR UPDATE`;
    const { [role]: _was, ...others } = await rolesOf(tx, businessId);
    const before = accessOf(role, { [role]: _was }, null);
    const chosen = permissions && tidyAccess(role, permissions);
    const after = chosen ?? usualAccess(role);
    requireSureOf(session, role, before, after);
    const next = chosen ? { ...others, [role]: chosen } : others;
    await tx.business.update({
      data: {
        rolePermissions:
          Object.keys(next).length > 0
            ? (next as Prisma.InputJsonObject)
            : Prisma.DbNull,
      },
      where: { id: businessId },
    });
    await audited(
      tx,
      actor,
      { id: businessId, type: "business" },
      "staff.role_access_changed",
      { after, before, role, usual: chosen === null },
    );
    return readRoles(tx, businessId);
  });

/** Gives one person access of their own; null goes back to their role's. */
export const setMemberAccess = (
  session: Stepped,
  businessId: string,
  membershipId: string,
  permissions: null | readonly Permission[],
): Promise<StaffView> =>
  withActor(session, businessId, "access.manage", async (tx, actor) => {
    requireTrading(actor);
    const member = await readMember(tx, businessId, membershipId);
    if (member.role === "OWNER")
      throw new AppError("FORBIDDEN", "an owner may do everything");
    const { role } = member;
    const before = toView(member).permissions;
    const chosen = permissions && tidyAccess(role, permissions);
    const after =
      chosen ?? accessOf(role, member.business.rolePermissions, null);
    requireSureOf(session, role, before, after);
    await tx.membership.update({
      data: {
        permissions: chosen ?? Prisma.DbNull,
        updatedAt: new Date(),
        version: { increment: 1 },
      },
      where: { businessId_id: { businessId, id: membershipId } },
    });
    await audited(
      tx,
      actor,
      { id: membershipId, type: "membership" },
      "staff.access_changed",
      { after, before, role, usual: chosen === null },
    );
    return toView(await readMember(tx, businessId, membershipId));
  });
