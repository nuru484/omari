import {
  type AuditActorKind,
  type AuditEntryView,
  localPhone,
} from "@omari/core";

import type { ActorType } from "../../../generated/prisma/client";

import { pageSize } from "../../platform/page-size";
import { withActor } from "../../platform/authz";

const KIND: Record<ActorType, AuditActorKind> = {
  // A label Postgres keeps (an enum cannot lose one); nothing writes it.
  BANK_USER: "SYSTEM",
  OPERATOR: "OMARI",
  PERSON: "STAFF",
  SYSTEM: "SYSTEM",
};
const TYPE: Record<AuditActorKind, ActorType> = {
  OMARI: "OPERATOR",
  STAFF: "PERSON",
  SYSTEM: "SYSTEM",
};

/** Of what Omari's people wrote, a business is shown the change of status only. */
const statusOnly = (value: unknown): unknown =>
  typeof value === "object" && value !== null && "status" in value
    ? { status: value.status }
    : null;

/**
 * A business's audit trail for its Owner, newest first, 50 at a time
 * (design 3.6, UI-SPEC 4.1 item 43). Row-level security shows only this
 * business's entries. Staff are named as the business knows them; an entry
 * made by Omari says what was done and when, and keeps the operator, their
 * reason and their notes out. Entry ids are made in time order, so `after`
 * is the last id of the page before.
 */
export const listAudit = (
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
  filter: { action?: string; after?: string; who?: AuditActorKind },
): Promise<{ entries: AuditEntryView[]; next: null | string }> =>
  withActor(session, businessId, "audit.view", async (tx) => {
    const rows = await tx.auditEvent.findMany({
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      where: {
        businessId,
        ...(filter.action ? { action: { startsWith: filter.action } } : {}),
        ...(filter.after ? { id: { lt: filter.after } } : {}),
        ...(filter.who ? { actorType: TYPE[filter.who] } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    const people = page.flatMap((row) =>
      row.actorType === "PERSON" && row.actorId ? [row.actorId] : [],
    );
    // Whoever acted in a business is, or was, one of its members.
    const members = await tx.membership.findMany({
      select: {
        name: true,
        person: { select: { phone: true } },
        personId: true,
      },
      where: { businessId, personId: { in: [...new Set(people)] } },
    });
    const nameOf = (personId: null | string) => {
      const member = members.find((found) => found.personId === personId);
      return member ? (member.name ?? localPhone(member.person.phone)) : null;
    };
    return {
      entries: page.map((row) => {
        const omari = row.actorType === "OPERATOR";
        return {
          action: row.action,
          actor: {
            kind: KIND[row.actorType],
            name: row.actorType === "PERSON" ? nameOf(row.actorId) : null,
          },
          after: omari ? statusOnly(row.after) : row.after,
          before: omari ? statusOnly(row.before) : row.before,
          id: row.id,
          occurredAt: row.occurredAt.toISOString(),
          reason: omari ? null : row.reason,
          resource: { id: row.resourceId, type: row.resourceType },
        };
      }),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });
