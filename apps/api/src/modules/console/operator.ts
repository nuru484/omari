import {
  AppError,
  OPERATOR_PERMISSIONS,
  type OperatorPermission,
  type OperatorView,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { type AuditEntry, writeAudit } from "../../platform/audit";
import { pictureUrl } from "../../platform/brand";
import { opsDb, type Tx } from "../../platform/db";

/** The verified operator a console request comes from. */
export interface OperatorContext {
  /** Sent back by the console as X-CSRF-Token on anything that changes something. */
  csrfToken: string;
  email: string;
  id: string;
  name: string;
  permissions: ReadonlySet<OperatorPermission>;
  photoUrl: null | string;
  role: string;
  sessionId: string;
  twoFactor: boolean;
}

const isPermission = (text: string): text is OperatorPermission =>
  (OPERATOR_PERMISSIONS as readonly string[]).includes(text);

/**
 * What a role holds. The built-in Administrator holds every permission,
 * including ones added after it was made; any other role holds what its row
 * names, less anything the code no longer knows.
 */
export const permissionsOf = (role: {
  permissions: string[];
  system: boolean;
}): OperatorPermission[] =>
  role.system
    ? [...OPERATOR_PERMISSIONS]
    : role.permissions.filter(isPermission);

export const toOperatorView = (operator: {
  email: string;
  id: string;
  name: string;
  photoKey: null | string;
  role: { name: string; permissions: string[]; system: boolean };
  totpConfirmedAt: Date | null;
}): OperatorView => ({
  email: operator.email,
  id: operator.id,
  name: operator.name,
  permissions: permissionsOf(operator.role),
  photoUrl: pictureUrl(operator.photoKey),
  role: operator.role.name,
  twoFactor: operator.totpConfirmedAt !== null,
});

/** Fails closed: the operator's role must hold the permission. */
export function allow(
  operator: OperatorContext,
  permission: OperatorPermission,
): void {
  if (!operator.permissions.has(permission))
    throw new AppError("FORBIDDEN", `${operator.role} lacks ${permission}`);
}

export interface OperatorScope {
  /** The business acted on or read, so its audit entry is filed under it. */
  businessId?: string;
  permission: OperatorPermission;
  /**
   * A read of a merchant's record: written to the audit trail, where the
   * merchant sees it too (design 3.9). `reason` is what the operator gave
   * for a sensitive read.
   */
  read?: {
    action: string;
    reason?: string;
    resource: { id?: string; type: string };
  };
}

/**
 * Runs a console use case as an operator (design 3.6): the permission is
 * checked, the work runs as omari_ops in one transaction that carries the
 * business, and a read of a merchant's record leaves its audit entry in
 * that same transaction.
 */
export function withOperatorScope<T>(
  operator: OperatorContext,
  scope: OperatorScope,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  allow(operator, scope.permission);
  return opsDb.$transaction(async (tx) => {
    if (scope.businessId)
      await tx.$executeRaw`SELECT set_config('app.business_id', ${scope.businessId}, true)`;
    if (scope.read)
      await auditAs(tx, operator, {
        action: scope.read.action,
        resource: scope.read.resource,
        ...(scope.read.reason ? { reason: scope.read.reason } : {}),
      });
    return work(tx);
  });
}

/** An audit entry in an operator's name, in the caller's transaction. */
export const auditAs = (
  tx: Tx,
  operator: Pick<OperatorContext, "id">,
  entry: {
    after?: Prisma.InputJsonValue;
    before?: Prisma.InputJsonValue;
  } & Pick<AuditEntry, "action" | "reason" | "resource">,
): Promise<void> =>
  writeAudit(tx, {
    ...entry,
    actor: { id: operator.id, type: "OPERATOR" },
    realm: "CONSOLE",
  });
