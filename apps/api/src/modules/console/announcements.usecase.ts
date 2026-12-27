import {
  type AnnouncementInput,
  type AnnouncementKind,
  type AnnouncementRow,
  AppError,
  newId,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { pageSize } from "../../platform/page-size";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

const DAY_MS = 86_400_000;
/** One with no last day still leaves the bells, though nobody withdraws it. */
const LONGEST_DAYS = 90;
const CHUNK = 1000;

const NEEDS = { permission: "settings.manage" } as const;
const keyOf = (id: string) => `announcement:${id}`;

/** What was announced, newest first, with how many people have read each. */
export const listAnnouncements = (
  operator: OperatorContext,
  after?: string,
): Promise<{ announcements: AnnouncementRow[]; next: null | string }> =>
  withOperatorScope(operator, NEEDS, async (tx) => {
    const rows = await tx.announcement.findMany({
      include: {
        author: { select: { name: true } },
        plan: { select: { name: true } },
      },
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      ...(after ? { where: { id: { lt: after } } } : {}),
    });
    const page = rows.slice(0, pageSize());
    // The kind is written out so the small index of announcements is used.
    const read =
      page.length === 0
        ? []
        : await tx.$queryRaw<{ key: string; n: number }[]>`
            SELECT n.key, count(*)::int AS n
            FROM notification n
            JOIN notification_read r
              ON r.business_id = n.business_id AND r.notification_id = n.id
            WHERE n.kind LIKE 'announcement.%'
              AND n.key IN (${Prisma.join(page.map((row) => keyOf(row.id)))})
            GROUP BY n.key`;
    return {
      announcements: page.map((row) => ({
        body: row.body,
        businesses: row.businesses,
        createdAt: row.createdAt.toISOString(),
        createdBy: row.author.name,
        endsAt: row.endsAt?.toISOString() ?? null,
        id: row.id,
        kind: row.kind as AnnouncementKind,
        plan: row.plan?.name ?? null,
        readers: read.find(({ key }) => key === keyOf(row.id))?.n ?? 0,
        title: row.title,
        withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
      })),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });

/**
 * Tells every business, or those on one plan, at once: each gets it as a
 * notification its people read or put away one by one. Sent twice, it is
 * published once.
 *
 * ponytail: a business that joins later does not get it, and it cannot be
 * set for a later day. Make the notices in the worker if either is wanted,
 * or once there are too many businesses for one request.
 */
export const publishAnnouncement = (
  operator: OperatorContext,
  input: AnnouncementInput,
  now: Date = new Date(),
): Promise<{ businesses: number }> =>
  withOperatorScope(operator, NEEDS, async (tx) => {
    const again = await tx.announcement.findUnique({
      select: { businesses: true },
      where: { id: input.id },
    });
    if (again) return again;
    const { body, endsOn, id, kind, planId, title } = input;
    // Ghana keeps UTC: the last day is shown to its end.
    const endsAt = endsOn
      ? new Date(Date.parse(`${endsOn}T00:00:00.000Z`) + DAY_MS)
      : null;
    if (endsAt && endsAt <= now)
      throw new AppError("VALIDATION_FAILED", "its last day has passed");
    if (planId && (await tx.plan.count({ where: { id: planId } })) === 0)
      throw new AppError("VALIDATION_FAILED", "no such plan");
    const to = await tx.business.findMany({
      select: { id: true },
      where: {
        status: { not: "CLOSED" },
        ...(planId ? { subscription: { planId } } : {}),
      },
    });
    await tx.announcement.create({
      data: {
        body,
        businesses: to.length,
        createdBy: operator.id,
        endsAt,
        id,
        kind,
        planId,
        title,
      },
    });
    for (let at = 0; at < to.length; at += CHUNK)
      await tx.notification.createMany({
        data: to.slice(at, at + CHUNK).map((business) => ({
          body,
          businessId: business.id,
          createdAt: now,
          expiresAt: endsAt ?? new Date(now.getTime() + LONGEST_DAYS * DAY_MS),
          id: newId(),
          key: keyOf(id),
          kind: `announcement.${kind.toLowerCase()}`,
          permission: "business.view",
          realm: "BUSINESS",
          title,
        })),
      });
    await auditAs(tx, operator, {
      action: "announcement.published",
      after: { businesses: to.length, kind, title },
      resource: { id, type: "announcement" },
    });
    return { businesses: to.length };
  });

/** Takes one back: it leaves every strip and every list at once. */
export const withdrawAnnouncement = (
  operator: OperatorContext,
  id: string,
  now: Date = new Date(),
): Promise<void> =>
  withOperatorScope(operator, NEEDS, async (tx) => {
    const { count } = await tx.announcement.updateMany({
      data: { withdrawnAt: now },
      where: { id, withdrawnAt: null },
    });
    if (count === 0) throw new AppError("NOT_FOUND", "no such announcement");
    await tx.$executeRaw`
      DELETE FROM notification
      WHERE kind LIKE 'announcement.%' AND key = ${keyOf(id)}`;
    await auditAs(tx, operator, {
      action: "announcement.withdrawn",
      resource: { id, type: "announcement" },
    });
  });
