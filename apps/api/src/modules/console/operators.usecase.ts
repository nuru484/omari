import {
  AppError,
  newId,
  newToken,
  OPERATOR_PERMISSIONS,
  type OperatorPermission,
} from "@omari/core";

import { pictureUrl } from "../../platform/brand";
import { pageSize } from "../../platform/page-size";
import { hashToken } from "../../platform/auth";
import { isUniqueViolation, opsDb, type Tx } from "../../platform/db";
import { hashPassword, refuseWeak } from "../../platform/password";
import {
  auditAs,
  type OperatorContext,
  permissionsOf,
  withOperatorScope,
} from "./operator";

const DAY = 24 * 3_600_000;
/** How long a new operator has to choose their password. */
const SETUP_TTL_MS = 7 * DAY;

export interface OperatorRow {
  email: string;
  id: string;
  name: string;
  photoUrl: null | string;
  roleId: string;
  roleName: string;
  status: "ACTIVE" | "DEACTIVATED" | "INVITED";
  twoFactor: boolean;
}

export interface RoleRow {
  id: string;
  name: string;
  operators: number;
  permissions: OperatorPermission[];
  /** The built-in role: it holds everything and cannot be changed. */
  system: boolean;
}

/**
 * Makes an operator who has not chosen a password yet, and the one-time
 * link that lets them. Shared with the first operator's script, which has
 * no operator to act as.
 *
 * ponytail: the link is shown to whoever made the operator, to pass on by
 * hand. It is emailed once mail exists (design 8.8).
 */
export async function createOperatorRow(
  db: Tx,
  input: { email: string; name: string; roleId: string },
): Promise<{ id: string; setupToken: string }> {
  const setupToken = newToken();
  const id = newId();
  await db.operator.create({
    data: {
      ...input,
      id,
      setupExpiresAt: new Date(Date.now() + SETUP_TTL_MS),
      setupHash: hashToken(setupToken),
    },
  });
  return { id, setupToken };
}

/**
 * Whoever manages operators works within their own access: they give no
 * permission they lack, and change no role or person holding one.
 */
function withinOwn(
  operator: OperatorContext,
  touched: readonly OperatorPermission[],
): void {
  if (touched.some((permission) => !operator.permissions.has(permission)))
    throw new AppError("FORBIDDEN", "that access is beyond the operator's own");
}

/** Checks a role may be handed out, and keeps it as it is until that is done. */
async function mayHandOut(
  tx: Tx,
  operator: OperatorContext,
  roleId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM operator_role WHERE id = ${roleId}::uuid FOR SHARE`;
  const role = await tx.operatorRole.findUnique({ where: { id: roleId } });
  if (!role) throw new AppError("VALIDATION_FAILED", "unknown role");
  withinOwn(operator, permissionsOf(role));
}

/** The operators, 100 at a time in the order they were made. */
export const listOperators = (
  operator: OperatorContext,
  after?: string,
): Promise<{ next: null | string; operators: OperatorRow[] }> =>
  withOperatorScope(operator, { permission: "operator.manage" }, async (tx) => {
    const rows = await tx.operator.findMany({
      orderBy: { id: "asc" },
      select: {
        email: true,
        id: true,
        name: true,
        photoKey: true,
        role: { select: { name: true } },
        roleId: true,
        status: true,
        totpConfirmedAt: true,
      },
      take: pageSize(100) + 1,
      ...(after ? { where: { id: { gt: after } } } : {}),
    });
    const page = rows.slice(0, pageSize(100));
    return {
      next: rows.length > pageSize(100) ? (page.at(-1)?.id ?? null) : null,
      operators: page.map((row) => ({
        email: row.email,
        id: row.id,
        name: row.name,
        photoUrl: pictureUrl(row.photoKey),
        roleId: row.roleId,
        roleName: row.role.name,
        status: row.status,
        twoFactor: row.totpConfirmedAt !== null,
      })),
    };
  });

export async function createOperator(
  operator: OperatorContext,
  input: { email: string; name: string; roleId: string },
): Promise<{ id: string; setupToken: string }> {
  try {
    return await withOperatorScope(
      operator,
      { permission: "operator.manage" },
      async (tx) => {
        await mayHandOut(tx, operator, input.roleId);
        const created = await createOperatorRow(tx, input);
        await auditAs(tx, operator, {
          action: "operator.created",
          after: { email: input.email, roleId: input.roleId },
          resource: { id: created.id, type: "operator" },
        });
        return created;
      },
    );
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("ALREADY_MEMBER");
    throw error;
  }
}

/**
 * Changes an operator's role, or deactivates or reactivates them. A
 * deactivated operator's sessions end at once. Nobody changes themselves,
 * so the console cannot be left with nobody able to manage it by accident.
 */
export const changeOperator = (
  operator: OperatorContext,
  targetId: string,
  change: { active: boolean; roleId: string },
): Promise<void> =>
  withOperatorScope(operator, { permission: "operator.manage" }, async (tx) => {
    if (targetId === operator.id)
      throw new AppError("FORBIDDEN", "an operator does not change themselves");
    const before = await tx.operator.findUnique({
      select: { passwordHash: true, role: true, roleId: true, status: true },
      where: { id: targetId },
    });
    if (!before) throw new AppError("NOT_FOUND", "no such operator");
    withinOwn(operator, permissionsOf(before.role));
    await mayHandOut(tx, operator, change.roleId);
    const status = !change.active
      ? ("DEACTIVATED" as const)
      : before.passwordHash
        ? ("ACTIVE" as const)
        : ("INVITED" as const);
    await tx.operator.update({
      data: { roleId: change.roleId, status },
      where: { id: targetId },
    });
    if (status === "DEACTIVATED")
      await tx.operatorSession.updateMany({
        data: { revokedAt: new Date() },
        where: { operatorId: targetId, revokedAt: null },
      });
    await auditAs(tx, operator, {
      action: "operator.changed",
      after: { roleId: change.roleId, status },
      before: { roleId: before.roleId, status: before.status },
      resource: { id: targetId, type: "operator" },
    });
  });

/**
 * A new operator chooses their password with the one-time link. It makes
 * them active. An authenticator is theirs to turn on in settings.
 */
export async function setUpOperator(input: {
  password: string;
  token: string;
}): Promise<void> {
  await refuseWeak(input.password);
  const passwordHash = await hashPassword(input.password);
  const used = await opsDb.operator.updateMany({
    data: {
      passwordHash,
      setupExpiresAt: null,
      setupHash: null,
      status: "ACTIVE",
    },
    where: {
      setupExpiresAt: { gt: new Date() },
      setupHash: hashToken(input.token),
      status: "INVITED",
    },
  });
  if (used.count === 0) throw new AppError("INVITATION_GONE");
}

export const listRoles = (operator: OperatorContext): Promise<RoleRow[]> =>
  withOperatorScope(operator, { permission: "operator.manage" }, async (tx) =>
    (
      await tx.operatorRole.findMany({
        include: { _count: { select: { operators: true } } },
        orderBy: { name: "asc" },
        // ponytail: one page of 100 roles; a cursor when a console has more.
        take: 100,
      })
    ).map((role) => ({
      id: role.id,
      name: role.name,
      operators: role._count.operators,
      permissions: permissionsOf(role),
      system: role.system,
    })),
  );

/** Creates a role, or with `roleId` changes one. The built-in role is never changed. */
export async function saveRole(
  operator: OperatorContext,
  input: { name: string; permissions: readonly OperatorPermission[] },
  roleId?: string,
): Promise<{ id: string }> {
  const permissions = OPERATOR_PERMISSIONS.filter((permission) =>
    input.permissions.includes(permission),
  );
  try {
    return await withOperatorScope(
      operator,
      { permission: "operator.manage" },
      async (tx) => {
        const before = roleId
          ? await tx.operatorRole.findUnique({ where: { id: roleId } })
          : null;
        if (roleId && !before) throw new AppError("NOT_FOUND", "no such role");
        if (before?.system)
          throw new AppError("FORBIDDEN", "the built-in role is not changed");
        withinOwn(operator, permissions);
        if (before) withinOwn(operator, permissionsOf(before));
        const id = roleId ?? newId();
        const data = { name: input.name, permissions };
        if (roleId) await tx.operatorRole.update({ data, where: { id } });
        else await tx.operatorRole.create({ data: { ...data, id } });
        await auditAs(tx, operator, {
          action: roleId ? "operator_role.changed" : "operator_role.created",
          after: data,
          ...(before
            ? { before: { name: before.name, permissions: before.permissions } }
            : {}),
          resource: { id, type: "operator_role" },
        });
        return { id };
      },
    );
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError("VALIDATION_FAILED", "a role has that name");
    throw error;
  }
}

/** Removes a role nobody holds. */
export const deleteRole = (
  operator: OperatorContext,
  roleId: string,
): Promise<void> =>
  withOperatorScope(operator, { permission: "operator.manage" }, async (tx) => {
    const role = await tx.operatorRole.findUnique({
      include: { _count: { select: { operators: true } } },
      where: { id: roleId },
    });
    if (!role) throw new AppError("NOT_FOUND", "no such role");
    if (role.system || role._count.operators > 0)
      throw new AppError("CONFLICT", "the role is built in or still held");
    withinOwn(operator, permissionsOf(role));
    await tx.operatorRole.delete({ where: { id: roleId } });
    await auditAs(tx, operator, {
      action: "operator_role.deleted",
      before: { name: role.name, permissions: role.permissions },
      resource: { id: roleId, type: "operator_role" },
    });
  });
