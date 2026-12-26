import {
  can,
  type NotificationPage,
  type OperatorPermission,
  PERMISSIONS,
  type Permission,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { type Actor, withActor } from "../../platform/authz";
import { pageSize } from "../../platform/page-size";
import { opsDb, type Tx } from "../../platform/db";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const PAGE = 20;

async function page(
  tx: Tx,
  where: Prisma.NotificationWhereInput,
  readerId: string,
  after: string | undefined,
): Promise<NotificationPage> {
  const unread = await tx.notification.count({
    where: { AND: [where, { reads: { none: { readerId } } }] },
  });
  // An id is made in time order, so the newest is the largest.
  const rows = await tx.notification.findMany({
    include: { reads: { select: { readerId: true }, where: { readerId } } },
    orderBy: { id: "desc" },
    take: pageSize(PAGE) + 1,
    where: { AND: [where, after ? { id: { lt: after } } : {}] },
  });
  const shown = rows.slice(0, pageSize(PAGE));
  return {
    next: rows.length > pageSize(PAGE) ? (shown.at(-1)?.id ?? null) : null,
    notifications: shown.map((row) => ({
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      id: row.id,
      kind: row.kind,
      link: row.link,
      read: row.reads.length > 0,
      title: row.title,
    })),
    unread,
  };
}

async function mark(
  tx: Tx,
  where: Prisma.NotificationWhereInput,
  readerId: string,
  ids: readonly string[] | undefined,
): Promise<void> {
  const rows = await tx.notification.findMany({
    select: { businessId: true, id: true },
    where: {
      AND: [
        where,
        { reads: { none: { readerId } } },
        ids ? { id: { in: [...ids] } } : {},
      ],
    },
  });
  if (rows.length > 0)
    await tx.notificationRead.createMany({
      data: rows.map(({ businessId, id }) => ({
        businessId,
        notificationId: id,
        readerId,
      })),
      skipDuplicates: true,
    });
}

/** What a member may see: their role's, at their branches, since they joined. */
async function mine(
  tx: Tx,
  actor: Actor,
): Promise<Prisma.NotificationWhereInput> {
  const { createdAt } = await tx.membership.findUniqueOrThrow({
    select: { createdAt: true },
    where: {
      businessId_id: { businessId: actor.businessId, id: actor.membershipId },
    },
  });
  return {
    AND: [
      { OR: [{ membershipId: null }, { membershipId: actor.membershipId }] },
      actor.branches === "ALL"
        ? {}
        : {
            OR: [{ branchId: null }, { branchId: { in: [...actor.branches] } }],
          },
    ],
    businessId: actor.businessId,
    createdAt: { gte: createdAt },
    expiresAt: { gt: new Date() },
    permission: {
      in: (Object.keys(PERMISSIONS) as Permission[]).filter((permission) =>
        can(actor.role, permission),
      ),
    },
    realm: "BUSINESS",
  };
}

export const readNotifications = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<NotificationPage> =>
  withActor(session, businessId, "business.view", async (tx, actor) =>
    page(tx, await mine(tx, actor), actor.membershipId, after),
  );

export const markNotifications = (
  session: Session,
  businessId: string,
  ids?: readonly string[],
): Promise<void> =>
  withActor(session, businessId, "business.view", async (tx, actor) =>
    mark(tx, await mine(tx, actor), actor.membershipId, ids),
  );

interface Reader {
  id: string;
  permissions: ReadonlySet<OperatorPermission>;
}
const operators = ({ permissions }: Reader): Prisma.NotificationWhereInput => ({
  expiresAt: { gt: new Date() },
  permission: { in: [...permissions] },
  realm: "CONSOLE",
});

/** What an operator's role lets them see, across businesses. */
export const readConsoleNotifications = (
  operator: Reader,
  after?: string,
): Promise<NotificationPage> =>
  opsDb.$transaction((tx) => page(tx, operators(operator), operator.id, after));

export const markConsoleNotifications = (
  operator: Reader,
  ids?: readonly string[],
): Promise<void> =>
  opsDb.$transaction((tx) => mark(tx, operators(operator), operator.id, ids));
