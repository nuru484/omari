import {
  AppError,
  SMS_PROVIDERS,
  type SmsOverview,
  type SmsProviderName,
  type SmsRoute,
  type SmsUsagePage,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";

import { forgetSettings } from "../../platform/settings";
import { pageSize } from "../../platform/page-size";
import { platformGateway, SMS_ROUTE_KEY, smsRoute } from "../../platform/sms";
import { readBalance, smsMonth } from "../messaging";
import {
  allow,
  auditAs,
  type OperatorContext,
  withOperatorScope,
} from "./operator";

/*
 * Texts, as Omari sees them: what its accounts at the providers still
 * hold, which one messages go through, and what each business was given,
 * bought and used this month. A provider is asked only when an operator
 * opens the page.
 */

const monthStart = () => new Date(`${smsMonth()}-01T00:00:00Z`);

/** A month's figures by business: every query below reads from these. */
const usage = (since: Date) => Prisma.sql`
  WITH moved AS (
    SELECT business_id,
      sum(CASE type WHEN 'CONSUME' THEN credits WHEN 'REFUND' THEN -credits ELSE 0 END) AS used,
      sum(CASE type WHEN 'PURCHASE' THEN credits ELSE 0 END) AS bought
    FROM sms_credit_entry
    WHERE created_at >= ${since} AND type IN ('CONSUME', 'REFUND', 'PURCHASE')
    GROUP BY 1
  ), paid AS (
    SELECT business_id, sum(amount) AS paid FROM platform_charge
    WHERE status = 'PAID' AND paid_at >= ${since}
      AND kind IN ('SMS_CREDITS', 'SENDER_NAME', 'OWN_SMS')
    GROUP BY 1
  ), own AS (
    SELECT business_id, sum(segments) AS own_sent FROM sms_message
    WHERE own_account AND created_at >= ${since}
      AND status IN ('SENT', 'DELIVERED')
    GROUP BY 1
  ), rows AS (
    SELECT b.id, b.name,
      coalesce(m.used, 0)::bigint AS used,
      coalesce(m.bought, 0)::bigint AS bought,
      coalesce(p.paid, 0)::bigint AS paid,
      coalesce(o.own_sent, 0)::bigint AS own_sent,
      coalesce(a.balance, 0)::bigint AS balance,
      CASE WHEN a.allowance_month = ${smsMonth()} THEN a.allowance_given ELSE 0 END::bigint AS allowance,
      CASE WHEN a.allowance_month = ${smsMonth()} THEN a.allowance_left ELSE 0 END::bigint AS allowance_left,
      plan.name AS plan,
      account.provider AS own,
      coalesce(account.sender_name, s.name) AS sender_name
    FROM business b
    LEFT JOIN moved m ON m.business_id = b.id
    LEFT JOIN paid p ON p.business_id = b.id
    LEFT JOIN own o ON o.business_id = b.id
    LEFT JOIN sms_credit_account a ON a.business_id = b.id
    LEFT JOIN subscription sub ON sub.business_id = b.id
    LEFT JOIN plan ON plan.id = sub.plan_id
    LEFT JOIN own_sms_account account ON account.business_id = b.id AND account.enabled
    LEFT JOIN sender_id s ON s.business_id = b.id AND s.status = 'APPROVED'
    WHERE b.status <> 'CLOSED'
  )`;

/** Omari's accounts at the providers, and the month's totals. */
export async function smsOverview(
  operator: OperatorContext,
): Promise<SmsOverview> {
  const { sent, totals } = await withOperatorScope(
    operator,
    { permission: "plan.manage" },
    async (tx) => {
      const since = monthStart();
      const [sum] = await tx.$queryRaw<
        {
          bought: bigint;
          outstanding: bigint;
          own_sent: bigint;
          paid: bigint;
          used: bigint;
        }[]
      >`${usage(since)}
        SELECT coalesce(sum(used), 0)::bigint AS used,
          coalesce(sum(bought), 0)::bigint AS bought,
          coalesce(sum(paid), 0)::bigint AS paid,
          coalesce(sum(own_sent), 0)::bigint AS own_sent,
          coalesce(sum(balance), 0)::bigint AS outstanding
        FROM rows`;
      return {
        sent: await tx.smsMessage.groupBy({
          _sum: { segments: true },
          by: ["provider"],
          where: {
            createdAt: { gte: since },
            ownAccount: false,
            status: { in: ["SENT", "DELIVERED"] },
          },
        }),
        totals: {
          bought: Number(sum?.bought ?? 0n),
          outstanding: Number(sum?.outstanding ?? 0n),
          ownSent: Number(sum?.own_sent ?? 0n),
          paid: (sum?.paid ?? 0n).toString(),
          used: Number(sum?.used ?? 0n),
        },
      };
    },
  );
  const route = await smsRoute();
  // Together, outside the transaction: a slow provider holds up no connection.
  const accounts = await Promise.all(
    SMS_PROVIDERS.map(async (provider) => {
      const gateway = platformGateway(provider);
      return {
        ...(gateway
          ? await readBalance(gateway)
          : { balance: null, problem: null }),
        configured: gateway !== null,
        provider,
        role:
          route?.primary === provider
            ? ("PRIMARY" as const)
            : route?.backup === provider
              ? ("BACKUP" as const)
              : null,
        sent: sent.find((row) => row.provider === provider)?._sum.segments ?? 0,
      };
    }),
  );
  return { accounts, logOnly: route === null, month: smsMonth(), totals };
}

const PAGE = 20;

/** Every open business's texts this month, the heaviest users first. */
export const smsUsage = (
  operator: OperatorContext,
  { page, search }: { page: number; search?: string | undefined },
): Promise<SmsUsagePage> =>
  withOperatorScope(operator, { permission: "plan.manage" }, async (tx) => {
    const size = pageSize(PAGE);
    // Typed as it is: a percent sign or an underscore is looked for, not a wildcard.
    const like = `%${(search ?? "").replace(/[\\%_]/g, "\\$&")}%`;
    const rows = await tx.$queryRaw<
      {
        allowance: bigint;
        allowance_left: bigint;
        balance: bigint;
        bought: bigint;
        id: string;
        name: string;
        own: null | SmsProviderName;
        own_sent: bigint;
        paid: bigint;
        plan: null | string;
        sender_name: null | string;
        used: bigint;
      }[]
    >`${usage(monthStart())}
      SELECT * FROM rows WHERE name ILIKE ${like}
      ORDER BY used + own_sent DESC, name, id
      LIMIT ${size} OFFSET ${(page - 1) * size}`;
    const total = await tx.business.count({
      where: {
        status: { not: "CLOSED" },
        ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
      },
    });
    return {
      page,
      rows: rows.map((row) => ({
        allowance: Number(row.allowance),
        allowanceLeft: Number(row.allowance_left),
        balance: Number(row.balance),
        bought: Number(row.bought),
        businessId: row.id,
        businessName: row.name,
        own: row.own,
        ownSent: Number(row.own_sent),
        paid: row.paid.toString(),
        plan: row.plan,
        senderName: row.sender_name,
        used: Number(row.used),
      })),
      total,
    };
  });

/** Chooses which provider Omari's messages go through, and which stands behind it. */
export async function changeSmsRoute(
  operator: OperatorContext,
  route: SmsRoute,
): Promise<void> {
  allow(operator, "settings.manage");
  for (const provider of [route.primary, route.backup])
    if (provider && !platformGateway(provider))
      throw new AppError("VALIDATION_FAILED", `${provider} has no keys set`);
  const before = await smsRoute();
  await withOperatorScope(
    operator,
    { permission: "settings.manage" },
    async (tx) => {
      const data = {
        updatedAt: new Date(),
        updatedBy: operator.id,
        value: route,
      };
      await tx.platformSetting.upsert({
        create: { ...data, key: SMS_ROUTE_KEY },
        update: data,
        where: { key: SMS_ROUTE_KEY },
      });
      await auditAs(tx, operator, {
        action: "platform_setting.changed",
        after: { value: route },
        ...(before ? { before: { value: before } } : {}),
        resource: { id: SMS_ROUTE_KEY, type: "platform_setting" },
      });
    },
  );
  forgetSettings();
}
