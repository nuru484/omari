import { AppError } from "@omari/core";

import type { ActorType, Prisma } from "../../../generated/prisma/client";

import { pageSize } from "../../platform/page-size";
import {
  forgetSettings,
  isSettingKey,
  type SettingKey,
  SETTINGS,
  settingSchema,
} from "../../platform/settings";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

export interface SettingRow {
  /** What holds when nobody has set it. */
  default: number;
  description: string;
  key: SettingKey;
  /** The largest and smallest value it may be given. */
  max: number;
  min: number;
  /** When an operator last changed it; null while it is at its default. */
  updatedAt: null | string;
  value: number;
}

/** Every platform setting with its value now (UI-SPEC 4.1 item 53). */
export const listSettings = (
  operator: OperatorContext,
): Promise<SettingRow[]> =>
  withOperatorScope(operator, { permission: "settings.manage" }, async (tx) => {
    const rows = await tx.platformSetting.findMany({ take: 500 });
    const stored = new Map(rows.map((row) => [row.key, row]));
    return (Object.keys(SETTINGS) as SettingKey[]).sort().map((key) => {
      const row = stored.get(key);
      const parsed = settingSchema(key).safeParse(row?.value);
      return {
        default: SETTINGS[key].default,
        description: SETTINGS[key].description,
        key,
        max: SETTINGS[key].max,
        min: SETTINGS[key].min,
        updatedAt: row?.updatedAt.toISOString() ?? null,
        value: parsed.success ? parsed.data : SETTINGS[key].default,
      };
    });
  });

/**
 * Changes one setting. The value must be a whole number inside the bounds
 * written beside the setting in code: a console cannot switch a limit off.
 */
export async function changeSetting(
  operator: OperatorContext,
  key: string,
  value: unknown,
): Promise<void> {
  if (!isSettingKey(key)) throw new AppError("NOT_FOUND", "no such setting");
  const parsed = settingSchema(key).safeParse(value);
  if (!parsed.success)
    throw new AppError("VALIDATION_FAILED", `${key} is out of bounds`, [
      {
        message: parsed.error.issues[0]?.message ?? "Out of bounds",
        path: key,
      },
    ]);
  await withOperatorScope(
    operator,
    { permission: "settings.manage" },
    async (tx) => {
      const before = await tx.platformSetting.findUnique({ where: { key } });
      const data = {
        updatedAt: new Date(),
        updatedBy: operator.id,
        value: parsed.data,
      };
      await tx.platformSetting.upsert({
        create: { ...data, key },
        update: data,
        where: { key },
      });
      await auditAs(tx, operator, {
        action: "platform_setting.changed",
        after: { value: parsed.data },
        before: {
          value: (before?.value ??
            SETTINGS[key].default) as Prisma.InputJsonValue,
        },
        resource: { id: key, type: "platform_setting" },
      });
    },
  );
  forgetSettings();
}

export interface AuditRow {
  action: string;
  actorId: null | string;
  actorType: ActorType;
  after: unknown;
  before: unknown;
  businessId: null | string;
  id: string;
  occurredAt: string;
  realm: string;
  reason: null | string;
  resourceId: null | string;
  resourceType: string;
}

/**
 * The audit trail across businesses, newest first, 50 at a time (UI-SPEC
 * 4.1 item 57): by business, by who acted, and by what was done. Entry ids
 * are made in time order, so `after` is the last id of the page before.
 */
export const browseAudit = (
  operator: OperatorContext,
  filter: {
    action?: string;
    actorId?: string;
    after?: string;
    businessId?: string;
  },
): Promise<{ entries: AuditRow[]; next: null | string }> =>
  withOperatorScope(operator, { permission: "audit.read" }, async (tx) => {
    const rows = await tx.auditEvent.findMany({
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      where: {
        ...(filter.businessId ? { businessId: filter.businessId } : {}),
        ...(filter.actorId ? { actorId: filter.actorId } : {}),
        ...(filter.action ? { action: { startsWith: filter.action } } : {}),
        ...(filter.after ? { id: { lt: filter.after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    return {
      entries: page.map((row) => ({
        action: row.action,
        actorId: row.actorId,
        actorType: row.actorType,
        after: row.after,
        before: row.before,
        businessId: row.businessId,
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        realm: row.realm,
        reason: row.reason,
        resourceId: row.resourceId,
        resourceType: row.resourceType,
      })),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });
