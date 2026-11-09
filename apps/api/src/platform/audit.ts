import { newId } from "@omari/core";

import type { ActorType, Prisma, Realm } from "../../generated/prisma/client";
import type { Tx } from "./db";

import { currentContext } from "./logging";

export interface AuditEntry {
  action: string;
  actor: { id: null | string; type: ActorType };
  after?: Prisma.InputJsonValue;
  before?: Prisma.InputJsonValue;
  /** Defaults to the business the transaction serves. */
  businessId?: null | string;
  deviceId?: string;
  realm: Realm;
  reason?: string;
  resource: { id?: string; type: string };
}

/**
 * Records a write, or a sensitive read, in the caller's transaction, so the
 * entry commits or rolls back with the change. The table is append-only.
 */
export async function writeAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  const context = currentContext();
  await tx.auditEvent.createMany({
    data: [
      {
        action: entry.action,
        actorId: entry.actor.id,
        actorType: entry.actor.type,
        deviceId: entry.deviceId ?? null,
        id: newId(),
        ip: context?.ip ?? null,
        realm: entry.realm,
        reason: entry.reason ?? null,
        requestId: context?.requestId ?? null,
        resourceId: entry.resource.id ?? null,
        resourceType: entry.resource.type,
        ...(entry.after === undefined ? {} : { after: entry.after }),
        ...(entry.before === undefined ? {} : { before: entry.before }),
        ...(entry.businessId === undefined
          ? {}
          : { businessId: entry.businessId }),
      },
    ],
  });
}
