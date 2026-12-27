import {
  AppError,
  can,
  type CreditReport,
  type CustomersReport,
  type DailyReport,
  type ExceptionsReport,
  localPhone,
  mayOpenReport,
  type PaymentsReport,
  type ProductsReport,
  type ProfitReport,
  reportInfo,
  type ReportName,
  type ReportPeriod,
  type Reports,
  type ReportState,
  type SalesDay,
  type SalesReport,
  type StaffReport,
  type StaffRow,
  type StockReport,
  type TaxReport,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { type Actor, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { owingSince } from "../customers";
import { NOBODY } from "./rollups";

/*
 * Reports (design 7.24). Figures that a month is too many rows for come
 * from the rollups (design 5.5); what must never be stale, and what is
 * small, is read from the records themselves. Every report is limited to
 * the branches the reader works in, and carries where its figures stand.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const DAY_MS = 86_400_000;
const text = (value: bigint | null | undefined): string =>
  (value ?? 0n).toString();
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** What a reader is looking at: the period, and the branches it is limited to. */
interface Scope {
  actor: Actor;
  /** The branches to read; null for every branch of the business. */
  branches: null | string[];
  businessId: string;
  from: string;
  to: string;
}

/** A condition that keeps a query to the reader's branches. */
const inBranches = (scope: Scope, column: Prisma.Sql): Prisma.Sql =>
  scope.branches === null
    ? Prisma.sql`TRUE`
    : Prisma.sql`${column} = ANY(${scope.branches}::uuid[])`;

/** The days of a period as a condition on a date column. */
const inDays = (scope: Scope, column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`${column} >= ${scope.from}::date AND ${column} <= ${scope.to}::date`;

/** The instants of a period as a condition on a timestamp column. */
const inTime = (scope: Scope, column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`${column} >= ${scope.from}::date AND ${column} < ${scope.to}::date + interval '1 day'`;

/** Where a period's figures stand (design 5.5): last worked out, being worked out, and phones behind. */
async function stateOf(tx: Tx, scope: Scope): Promise<ReportState> {
  const [kept] = await tx.$queryRaw<{ at: Date | null }[]>`
    SELECT max(r.computed_at) AS at FROM daily_branch_rollup r
    WHERE r.business_id = ${scope.businessId}::uuid
      AND ${inDays(scope, Prisma.sql`r.business_date`)}
      AND ${inBranches(scope, Prisma.sql`r.branch_id`)}`;
  const [dirty] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM rollup_dirty d
    WHERE d.business_id = ${scope.businessId}::uuid
      AND ${inDays(scope, Prisma.sql`d.business_date`)}
      AND ${inBranches(scope, Prisma.sql`d.branch_id`)}`;
  // A phone that still holds sales made on or before the last day of the period.
  const behind = await tx.$queryRaw<
    {
      code: string;
      id: string;
      name: null | string;
      phone: null | string;
      seen: Date | null;
      since: Date;
    }[]
  >`
    SELECT v.id, v.code, COALESCE(m.name, v.name) AS name, v.name AS phone,
      v.last_seen_at AS seen, v.oldest_queued_at AS since
    FROM device v
    LEFT JOIN membership m ON m.business_id = v.business_id AND m.id = v.registered_by
    WHERE v.business_id = ${scope.businessId}::uuid AND v.status = 'ACTIVE'
      AND v.queue_length > 0 AND v.oldest_queued_at IS NOT NULL
      AND v.oldest_queued_at < ${scope.to}::date + interval '1 day'
      AND ${inBranches(scope, Prisma.sql`v.branch_id`)}
    ORDER BY v.oldest_queued_at LIMIT 20`;
  return {
    unsynced: behind.map((device) => ({
      deviceId: device.id,
      lastSeenAt: device.seen?.toISOString() ?? null,
      name: device.name ?? device.code,
      phone: device.phone,
      since: device.since.toISOString(),
    })),
    updatedAt: kept?.at?.toISOString() ?? null,
    updating: (dirty?.n ?? 0) > 0,
  };
}

/** The names of members, as the business knows them. */
async function memberNames(
  tx: Tx,
  businessId: string,
  ids: string[],
): Promise<Map<string, string>> {
  const members = await tx.membership.findMany({
    select: { id: true, name: true, person: { select: { phone: true } } },
    where: { businessId, id: { in: ids } },
  });
  return new Map(
    members.map((member) => [
      member.id,
      member.name ?? localPhone(member.person.phone),
    ]),
  );
}

/** What each member sold and took back in the period, the most sold first. */
async function staffRows(
  tx: Tx,
  scope: Scope,
  only?: string,
): Promise<StaffRow[]> {
  const rows = await tx.$queryRaw<
    {
      discount: bigint;
      membership_id: string;
      returned: bigint;
      returns: number;
      sales: number;
      total: bigint;
    }[]
  >`
    SELECT r.membership_id, sum(r.sales)::int AS sales, sum(r.total)::bigint AS total,
      sum(r.discount)::bigint AS discount, sum(r.returns)::int AS returns,
      sum(r.returned)::bigint AS returned
    FROM daily_staff_rollup r
    WHERE r.business_id = ${scope.businessId}::uuid
      AND ${inDays(scope, Prisma.sql`r.business_date`)}
      AND ${inBranches(scope, Prisma.sql`r.branch_id`)}
      AND ${only ? Prisma.sql`r.membership_id = ${only}::uuid` : Prisma.sql`TRUE`}
    GROUP BY r.membership_id
    ORDER BY sum(r.total) DESC, r.membership_id`;
  const names = await memberNames(
    tx,
    scope.businessId,
    rows.map((row) => row.membership_id),
  );
  return rows.map((row) => ({
    discount: text(row.discount),
    name:
      row.membership_id === NOBODY
        ? null
        : (names.get(row.membership_id) ?? "Someone no longer here"),
    returned: text(row.returned),
    returns: row.returns,
    sales: row.sales,
    total: text(row.total),
  }));
}

interface DaySums {
  cost: bigint;
  costed: bigint;
  credit: bigint;
  day: Date;
  detailed: bigint;
  discount: bigint;
  expenses: bigint;
  reported: bigint;
  returned: bigint;
  returned_tax: bigint;
  returns: number;
  sales: number;
  tax: bigint;
  total: bigint;
  verified: bigint;
}

/** The period's days from the branch rollups, the reader's branches added together. */
const daySums = (tx: Tx, scope: Scope) => tx.$queryRaw<DaySums[]>`
  SELECT r.business_date AS day, sum(r.sales)::int AS sales,
    sum(r.total)::bigint AS total, sum(r.discount)::bigint AS discount,
    sum(r.tax)::bigint AS tax, sum(r.verified)::bigint AS verified,
    sum(r.reported)::bigint AS reported, sum(r.credit)::bigint AS credit,
    sum(r.detailed)::bigint AS detailed, sum(r.cost)::bigint AS cost,
    sum(r.costed)::bigint AS costed, sum(r.returns)::int AS returns,
    sum(r.returned)::bigint AS returned,
    sum(r.returned_tax)::bigint AS returned_tax,
    sum(r.expenses)::bigint AS expenses
  FROM daily_branch_rollup r
  WHERE r.business_id = ${scope.businessId}::uuid
    AND ${inDays(scope, Prisma.sql`r.business_date`)}
    AND ${inBranches(scope, Prisma.sql`r.branch_id`)}
  GROUP BY r.business_date ORDER BY r.business_date`;

const sum = <T>(rows: T[], pick: (row: T) => bigint): bigint =>
  rows.reduce((all, row) => all + pick(row), 0n);

/** One day: sales, how they were paid, returns, and who sold. A cashier sees their own. */
async function daily(tx: Tx, scope: Scope): Promise<DailyReport> {
  const day = { ...scope, to: scope.from };
  const own = !can(scope.actor, "sale.view_all");
  const pendingOf = async () => {
    const [waiting] = await tx.$queryRaw<{ amount: bigint; n: number }[]>`
      SELECT count(*)::int AS n, coalesce(sum(s.total), 0)::bigint AS amount
      FROM sale s
      WHERE s.business_id = ${scope.businessId}::uuid
        AND s.status = 'AWAITING_PAYMENT'
        AND ${inBranches(scope, Prisma.sql`s.branch_id`)}
        AND ${own ? Prisma.sql`s.created_by = ${scope.actor.membershipId}::uuid` : Prisma.sql`TRUE`}`;
    return { amount: text(waiting?.amount), count: waiting?.n ?? 0 };
  };
  const byStaff = await staffRows(
    tx,
    day,
    own ? scope.actor.membershipId : undefined,
  );
  if (own) {
    // Their own day: what they sold and took back, and nothing of anyone else's.
    const [mine] = byStaff;
    const total = BigInt(mine?.total ?? "0");
    const returned = BigInt(mine?.returned ?? "0");
    return {
      byMethod: [],
      byStaff,
      day: scope.from,
      discount: mine?.discount ?? "0",
      net: text(total - returned),
      pending: await pendingOf(),
      returned: text(returned),
      returns: mine?.returns ?? 0,
      sales: mine?.sales ?? 0,
      state: await stateOf(tx, day),
      tax: "0",
      total: text(total),
    };
  }
  const [sums] = await daySums(tx, day);
  const tenders = await tx.$queryRaw<
    {
      amount: bigint;
      count: number;
      evidence_class: string;
      method: DailyReport["byMethod"][number]["method"];
    }[]
  >`
    SELECT r.method::text AS method, r.evidence_class::text AS evidence_class,
      sum(r.count)::int AS count, sum(r.amount)::bigint AS amount
    FROM daily_tender_rollup r
    WHERE r.business_id = ${scope.businessId}::uuid
      AND r.business_date = ${scope.from}::date
      AND ${inBranches(scope, Prisma.sql`r.branch_id`)}
    GROUP BY 1, 2 ORDER BY 1, 2`;
  return {
    byMethod: tenders.map((row) => ({
      amount: text(row.amount),
      count: row.count,
      method: row.method,
      verified: row.evidence_class === "PROVIDER_VERIFIED",
    })),
    byStaff,
    day: scope.from,
    discount: text(sums?.discount),
    net: text((sums?.total ?? 0n) - (sums?.returned ?? 0n)),
    pending: await pendingOf(),
    returned: text(sums?.returned),
    returns: sums?.returns ?? 0,
    sales: sums?.sales ?? 0,
    state: await stateOf(tx, day),
    tax: text(sums?.tax),
    total: text(sums?.total),
  };
}

const salesDay = (row: Omit<DaySums, "day">): Omit<SalesDay, "day"> => ({
  credit: text(row.credit),
  detailed: text(row.detailed),
  discount: text(row.discount),
  net: text(row.total - row.returned),
  reported: text(row.reported),
  returned: text(row.returned),
  sales: row.sales,
  total: text(row.total),
  verified: text(row.verified),
});

/** Sales by day, with what stands behind the money and how much had its products named. */
async function sales(tx: Tx, scope: Scope): Promise<SalesReport> {
  const days = await daySums(tx, scope);
  const all = (pick: (row: DaySums) => bigint) => sum(days, pick);
  return {
    days: days.map((row) => ({ ...salesDay(row), day: dayOf(row.day) })),
    state: await stateOf(tx, scope),
    totals: salesDay({
      cost: all((row) => row.cost),
      costed: all((row) => row.costed),
      credit: all((row) => row.credit),
      detailed: all((row) => row.detailed),
      discount: all((row) => row.discount),
      expenses: all((row) => row.expenses),
      reported: all((row) => row.reported),
      returned: all((row) => row.returned),
      returned_tax: all((row) => row.returned_tax),
      returns: days.reduce((n, row) => n + row.returns, 0),
      sales: days.reduce((n, row) => n + row.sales, 0),
      tax: all((row) => row.tax),
      total: all((row) => row.total),
      verified: all((row) => row.verified),
    }),
  };
}

/**
 * Mobile money in the period, read live: tries on sales and on credit
 * repayments, never what a business paid Omari. A repayment belongs to no
 * branch, so it is counted only when every branch is.
 */
async function payments(tx: Tx, scope: Scope): Promise<PaymentsReport> {
  const [row] = await tx.$queryRaw<
    {
      amount: bigint;
      attempts: number;
      failed: number;
      fees: bigint;
      paid_out: bigint;
      succeeded: number;
      waiting: number;
    }[]
  >`
    SELECT count(*)::int AS attempts,
      (count(*) FILTER (WHERE a.status = 'SUCCEEDED'))::int AS succeeded,
      (count(*) FILTER (WHERE a.status IN ('FAILED', 'REVERSED')))::int AS failed,
      (count(*) FILTER (WHERE a.status IN ('CREATED', 'PENDING', 'UNKNOWN')))::int AS waiting,
      coalesce(sum(a.amount) FILTER (WHERE a.status = 'SUCCEEDED'), 0)::bigint AS amount,
      coalesce(sum(a.platform_fee + coalesce(a.provider_fee, 0))
        FILTER (WHERE a.status = 'SUCCEEDED'), 0)::bigint AS fees,
      coalesce(sum(a.amount) FILTER (
        WHERE a.status = 'SUCCEEDED' AND a.settlement_status = 'SETTLED'), 0)::bigint AS paid_out
    FROM payment_attempt a
    LEFT JOIN sale_tender t ON t.business_id = a.business_id AND t.id = a.tender_id
    LEFT JOIN sale s ON s.business_id = t.business_id AND s.id = t.sale_id
    WHERE a.business_id = ${scope.businessId}::uuid
      AND a.purpose::text <> 'PLATFORM'
      AND ${inTime(scope, Prisma.sql`a.initiated_at`)}
      AND ${
        scope.branches === null
          ? Prisma.sql`TRUE`
          : Prisma.sql`s.branch_id = ANY(${scope.branches}::uuid[])`
      }`;
  const amount = row?.amount ?? 0n;
  const fees = row?.fees ?? 0n;
  return {
    amount: text(amount),
    attempts: row?.attempts ?? 0,
    failed: row?.failed ?? 0,
    fees: text(fees),
    net: text(amount - fees),
    paidOut: text(row?.paid_out),
    state: await stateOf(tx, scope),
    succeeded: row?.succeeded ?? 0,
    toPayOut: text(amount - (row?.paid_out ?? 0n)),
    waiting: row?.waiting ?? 0,
  };
}

/** What sold: the 100 that brought in most, and counted items that sold nothing. */
async function products(tx: Tx, scope: Scope): Promise<ProductsReport> {
  const costs = can(scope.actor, "cost.view");
  const rows = await tx.$queryRaw<
    {
      base_unit: string;
      cost: bigint;
      costed: bigint;
      name: string;
      quantity: bigint;
      returned_amount: bigint;
      returned_quantity: bigint;
      revenue: bigint;
      variant_id: string;
    }[]
  >`
    SELECT r.variant_id, v.base_unit,
      p.name || CASE WHEN v.name IS NULL THEN '' ELSE ', ' || v.name END AS name,
      sum(r.quantity)::bigint AS quantity, sum(r.revenue)::bigint AS revenue,
      sum(r.cost)::bigint AS cost, sum(r.costed)::bigint AS costed,
      sum(r.returned_quantity)::bigint AS returned_quantity,
      sum(r.returned_amount)::bigint AS returned_amount
    FROM daily_product_rollup r
    JOIN variant v ON v.business_id = r.business_id AND v.id = r.variant_id
    JOIN product p ON p.business_id = v.business_id AND p.id = v.product_id
    WHERE r.business_id = ${scope.businessId}::uuid
      AND ${inDays(scope, Prisma.sql`r.business_date`)}
      AND ${inBranches(scope, Prisma.sql`r.branch_id`)}
    GROUP BY r.variant_id, v.base_unit, p.name, v.name
    ORDER BY sum(r.revenue) DESC, r.variant_id`;
  const slow = await tx.$queryRaw<
    { base_unit: string; name: string; on_hand: bigint; variant_id: string }[]
  >`
    SELECT v.id AS variant_id, v.base_unit,
      p.name || CASE WHEN v.name IS NULL THEN '' ELSE ', ' || v.name END AS name,
      sum(sp.on_hand)::bigint AS on_hand
    FROM stock_position sp
    JOIN variant v ON v.business_id = sp.business_id AND v.id = sp.variant_id
    JOIN product p ON p.business_id = v.business_id AND p.id = v.product_id
    WHERE sp.business_id = ${scope.businessId}::uuid
      AND ${inBranches(scope, Prisma.sql`sp.branch_id`)}
      AND p.status = 'ACTIVE' AND v.status = 'ACTIVE' AND p.kind = 'STOCKED'
      AND NOT EXISTS (
        SELECT 1 FROM daily_product_rollup r
        WHERE r.business_id = sp.business_id AND r.variant_id = sp.variant_id
          AND r.quantity > 0
          AND ${inDays(scope, Prisma.sql`r.business_date`)}
          AND ${inBranches(scope, Prisma.sql`r.branch_id`)})
    GROUP BY v.id, v.base_unit, p.name, v.name
    HAVING sum(sp.on_hand) > 0
    ORDER BY sum(sp.on_hand) DESC, v.id LIMIT 50`;
  return {
    best: rows.slice(0, 100).map((row) => ({
      baseUnit: row.base_unit,
      name: row.name,
      quantity: text(row.quantity),
      returnedAmount: text(row.returned_amount),
      returnedQuantity: text(row.returned_quantity),
      revenue: text(row.revenue),
      variantId: row.variant_id,
      ...(costs
        ? {
            cost: row.costed > 0n ? text(row.cost) : null,
            margin: row.costed > 0n ? text(row.costed - row.cost) : null,
          }
        : {}),
    })),
    slow: slow.map((row) => ({
      baseUnit: row.base_unit,
      name: row.name,
      onHand: text(row.on_hand),
      variantId: row.variant_id,
    })),
    sold: rows.filter((row) => row.quantity > 0n).length,
    state: await stateOf(tx, scope),
  };
}

/** Stock as it stands now, with what moved and what was counted in the period. Read live. */
async function stock(tx: Tx, scope: Scope): Promise<StockReport> {
  const costs = can(scope.actor, "cost.view");
  const counted = Prisma.sql`
    FROM stock_position sp
    JOIN variant v ON v.business_id = sp.business_id AND v.id = sp.variant_id
    JOIN product p ON p.business_id = v.business_id AND p.id = v.product_id
    WHERE sp.business_id = ${scope.businessId}::uuid
      AND ${inBranches(scope, Prisma.sql`sp.branch_id`)}
      AND p.status = 'ACTIVE' AND v.status = 'ACTIVE' AND p.kind = 'STOCKED'`;
  const name = Prisma.sql`p.name || CASE WHEN v.name IS NULL THEN '' ELSE ', ' || v.name END`;
  const [held] = await tx.$queryRaw<
    { items: number; negative: number; value: bigint }[]
  >`
    SELECT count(*)::int AS items,
      (count(*) FILTER (WHERE sp.on_hand < 0))::int AS negative,
      coalesce(sum((sp.on_hand * sp.average_cost + 500000) / 1000000)
        FILTER (WHERE sp.on_hand > 0 AND sp.average_cost IS NOT NULL), 0)::bigint AS value
    ${counted}`;
  const low = await tx.$queryRaw<
    { base_unit: string; name: string; on_hand: bigint; reorder_at: bigint }[]
  >`
    SELECT ${name} AS name, v.base_unit, sp.on_hand, sp.reorder_at
    ${counted} AND sp.reorder_at IS NOT NULL AND sp.on_hand <= sp.reorder_at
    ORDER BY sp.on_hand - sp.reorder_at, sp.variant_id LIMIT 50`;
  const expiring = await tx.$queryRaw<
    { expires_on: Date; name: string; quantity: bigint }[]
  >`
    SELECT ${name} AS name, b.expires_on, sum(bp.on_hand)::bigint AS quantity
    FROM stock_batch_position bp
    JOIN batch b ON b.business_id = bp.business_id AND b.id = bp.batch_id
    JOIN variant v ON v.business_id = bp.business_id AND v.id = bp.variant_id
    JOIN product p ON p.business_id = v.business_id AND p.id = v.product_id
    WHERE bp.business_id = ${scope.businessId}::uuid
      AND ${inBranches(scope, Prisma.sql`bp.branch_id`)}
      AND bp.on_hand > 0 AND b.expires_on IS NOT NULL
      AND b.expires_on <= current_date + 30
    GROUP BY p.name, v.name, b.expires_on, bp.variant_id
    ORDER BY b.expires_on, bp.variant_id LIMIT 50`;
  const movements = await tx.$queryRaw<{ count: number; type: string }[]>`
    SELECT m.type::text AS type, count(*)::int AS count
    FROM stock_movement m
    WHERE m.business_id = ${scope.businessId}::uuid
      AND ${inBranches(scope, Prisma.sql`m.branch_id`)}
      AND ${inTime(scope, Prisma.sql`m.occurred_at`)}
    GROUP BY 1 ORDER BY 1`;
  const [variances] = await tx.$queryRaw<
    { counts: number; lines: number; worth: bigint }[]
  >`
    SELECT count(DISTINCT k.id)::int AS counts,
      (count(*) FILTER (WHERE l.counted <> l.book))::int AS lines,
      coalesce(sum(((l.counted - l.book) * l.unit_cost) / 1000000)
        FILTER (WHERE l.unit_cost IS NOT NULL), 0)::bigint AS worth
    FROM stocktake k
    LEFT JOIN stocktake_line l ON l.business_id = k.business_id AND l.stocktake_id = k.id
    WHERE k.business_id = ${scope.businessId}::uuid AND k.status = 'POSTED'
      AND ${inBranches(scope, Prisma.sql`k.branch_id`)}
      AND ${inTime(scope, Prisma.sql`k.closed_at`)}`;
  return {
    expiring: expiring.map((row) => ({
      expiresOn: dayOf(row.expires_on),
      name: row.name,
      quantity: text(row.quantity),
    })),
    items: held?.items ?? 0,
    low: low.map((row) => ({
      baseUnit: row.base_unit,
      name: row.name,
      onHand: text(row.on_hand),
      reorderAt: text(row.reorder_at),
    })),
    movements,
    negative: held?.negative ?? 0,
    state: await stateOf(tx, scope),
    ...(costs ? { value: text(held?.value) } : {}),
    variances: {
      counts: variances?.counts ?? 0,
      lines: variances?.lines ?? 0,
      ...(costs ? { worth: text(variances?.worth) } : {}),
    },
  };
}

/** Customers: how many, who bought and bought again, the biggest buyers, and consent. */
async function customers(tx: Tx, scope: Scope): Promise<CustomersReport> {
  const [counts] = await tx.$queryRaw<
    {
      added: number;
      agreed: number;
      none: number;
      stopped: number;
      total: number;
    }[]
  >`
    SELECT count(*)::int AS total,
      (count(*) FILTER (WHERE ${inTime(scope, Prisma.sql`c.created_at`)}))::int AS added,
      (count(*) FILTER (WHERE c.consent = 'GRANTED'))::int AS agreed,
      (count(*) FILTER (WHERE c.consent = 'WITHDRAWN'))::int AS stopped,
      (count(*) FILTER (WHERE c.consent = 'NONE'))::int AS none
    FROM customer c
    WHERE c.business_id = ${scope.businessId}::uuid AND c.anonymised_at IS NULL`;
  const buyers = await tx.$queryRaw<
    { name: string; sales: number; total: bigint }[]
  >`
    SELECT c.name, count(*)::int AS sales, sum(s.total)::bigint AS total
    FROM sale s
    JOIN customer c ON c.business_id = s.business_id AND c.id = s.customer_id
    WHERE s.business_id = ${scope.businessId}::uuid AND s.status = 'COMPLETED'
      AND c.anonymised_at IS NULL
      AND ${inDays(scope, Prisma.sql`s.business_date`)}
      AND ${inBranches(scope, Prisma.sql`s.branch_id`)}
    GROUP BY c.id, c.name
    ORDER BY sum(s.total) DESC, c.id`;
  return {
    added: counts?.added ?? 0,
    buyers: buyers.length,
    consent: {
      agreed: counts?.agreed ?? 0,
      none: counts?.none ?? 0,
      stopped: counts?.stopped ?? 0,
    },
    repeat: buyers.filter((row) => row.sales > 1).length,
    state: await stateOf(tx, scope),
    top: buyers.slice(0, 20).map((row) => ({
      name: row.name,
      sales: row.sales,
      total: text(row.total),
    })),
    total: counts?.total ?? 0,
  };
}

const AGES: { label: string; upTo: number }[] = [
  { label: "Up to 7 days", upTo: 7 },
  { label: "8 to 30 days", upTo: 30 },
  { label: "31 to 60 days", upTo: 60 },
  { label: "More than 60 days", upTo: Number.POSITIVE_INFINITY },
];

/**
 * Credit: what is owed now and how old it is, read live, and what was
 * charged, repaid and written off in the period. Credit belongs to the
 * customer, not to a branch, so it is the whole business's.
 */
async function credit(tx: Tx, scope: Scope): Promise<CreditReport> {
  const debtors = await tx.customer.findMany({
    select: { balance: true, id: true },
    where: { balance: { gt: 0n }, businessId: scope.businessId },
  });
  const since = await owingSince(
    tx,
    scope.businessId,
    debtors.map((debtor) => debtor.id),
  );
  const now = Date.now();
  const ageing = AGES.map((age) => ({ ...age, amount: 0n, customers: 0 }));
  for (const debtor of debtors) {
    const days = Math.floor(
      (now - (since.get(debtor.id)?.getTime() ?? now)) / DAY_MS,
    );
    const bucket = ageing.find((age) => days <= age.upTo);
    if (!bucket) continue;
    bucket.amount += debtor.balance;
    bucket.customers += 1;
  }
  const moved = await tx.$queryRaw<
    { amount: bigint; type: string; verified: boolean }[]
  >`
    SELECT e.type::text AS type,
      (e.evidence_class = 'PROVIDER_VERIFIED') AS verified,
      sum(e.amount)::bigint AS amount
    FROM credit_entry e
    WHERE e.business_id = ${scope.businessId}::uuid
      AND ${inTime(scope, Prisma.sql`e.occurred_at`)}
    GROUP BY 1, 2`;
  const of = (type: string, verified?: boolean) =>
    sum(
      moved.filter(
        (row) =>
          row.type === type &&
          (verified === undefined || row.verified === verified),
      ),
      (row) => (row.amount < 0n ? -row.amount : row.amount),
    );
  return {
    ageing: ageing.map((age) => ({
      amount: text(age.amount),
      customers: age.customers,
      label: age.label,
    })),
    charged: text(of("CHARGE") + of("OPENING")),
    debtors: debtors.length,
    owed: text(sum(debtors, (debtor) => debtor.balance)),
    repaid: text(of("PAYMENT")),
    repaidVerified: text(of("PAYMENT", true)),
    state: await stateOf(tx, scope),
    writtenOff: text(of("WRITE_OFF")),
  };
}

/** What was sold, what it cost, what was spent, and what is left, with what could not be seen. */
async function profit(tx: Tx, scope: Scope): Promise<ProfitReport> {
  const days = await daySums(tx, scope);
  const all = (pick: (row: DaySums) => bigint) => sum(days, pick);
  const total = all((row) => row.total);
  const returned = all((row) => row.returned);
  const tax = all((row) => row.tax) - all((row) => row.returned_tax);
  const cost = all((row) => row.cost);
  const expenses = all((row) => row.expenses);
  const revenue = total - returned - tax;
  const byCategory = await tx.$queryRaw<{ amount: bigint; name: string }[]>`
    SELECT c.name, sum(e.amount)::bigint AS amount
    FROM expense e
    JOIN expense_category c ON c.business_id = e.business_id AND c.id = e.category_id
    WHERE e.business_id = ${scope.businessId}::uuid AND e.deleted_at IS NULL
      AND ${inDays(scope, Prisma.sql`e.spent_on`)}
      AND ${inBranches(scope, Prisma.sql`e.branch_id`)}
    GROUP BY c.id, c.name ORDER BY sum(e.amount) DESC, c.name`;
  return {
    costOfGoods: text(cost),
    coverage: {
      costed: text(all((row) => row.costed)),
      detailed: text(all((row) => row.detailed)),
      sales: text(total),
    },
    expenses: text(expenses),
    expensesByCategory: byCategory.map((row) => ({
      amount: text(row.amount),
      name: row.name,
    })),
    profit: text(revenue - cost - expenses),
    returned: text(returned),
    revenue: text(revenue),
    state: await stateOf(tx, scope),
    tax: text(tax),
    total: text(total),
  };
}

/** Tax by rule: what sales of the period carried, less what went back with returns made in it. */
async function tax(tx: Tx, scope: Scope): Promise<TaxReport> {
  const charged = await tx.$queryRaw<
    { amount: bigint; id: string; name: string; rate_bp: number }[]
  >`
    SELECT part->>'id' AS id, part->>'name' AS name,
      (part->>'rateBp')::int AS rate_bp,
      sum((part->>'amount')::bigint)::bigint AS amount
    FROM sale s, jsonb_array_elements(s.tax_parts) AS part
    WHERE s.business_id = ${scope.businessId}::uuid AND s.status = 'COMPLETED'
      AND s.tax_parts IS NOT NULL
      AND ${inDays(scope, Prisma.sql`s.business_date`)}
      AND ${inBranches(scope, Prisma.sql`s.branch_id`)}
    GROUP BY 1, 2, 3`;
  const back = await tx.$queryRaw<
    { amount: bigint; id: string; name: string; rate_bp: number }[]
  >`
    SELECT part->>'id' AS id, part->>'name' AS name,
      (part->>'rateBp')::int AS rate_bp,
      sum((part->>'amount')::bigint)::bigint AS amount
    FROM sale_return r, jsonb_array_elements(r.tax_parts) AS part
    WHERE r.business_id = ${scope.businessId}::uuid AND r.tax_parts IS NOT NULL
      AND ${inTime(scope, Prisma.sql`r.created_at`)}
      AND ${inBranches(scope, Prisma.sql`r.branch_id`)}
    GROUP BY 1, 2, 3`;
  const [counts] = await tx.$queryRaw<{ taxed: number; total: number }[]>`
    SELECT count(*)::int AS total, (count(*) FILTER (WHERE s.tax > 0))::int AS taxed
    FROM sale s
    WHERE s.business_id = ${scope.businessId}::uuid AND s.status = 'COMPLETED'
      AND ${inDays(scope, Prisma.sql`s.business_date`)}
      AND ${inBranches(scope, Prisma.sql`s.branch_id`)}`;
  const rules = new Map<
    string,
    { charged: bigint; name: string; rateBp: number; returned: bigint }
  >();
  for (const row of charged)
    rules.set(row.id, {
      charged: row.amount,
      name: row.name,
      rateBp: row.rate_bp,
      returned: 0n,
    });
  for (const row of back) {
    const held = rules.get(row.id);
    rules.set(row.id, {
      charged: held?.charged ?? 0n,
      name: row.name,
      rateBp: row.rate_bp,
      returned: (held?.returned ?? 0n) + row.amount,
    });
  }
  const byRule = [...rules.values()].sort(
    (a, b) => b.rateBp - a.rateBp || a.name.localeCompare(b.name),
  );
  const allCharged = sum(byRule, (rule) => rule.charged);
  const allBack = sum(byRule, (rule) => rule.returned);
  return {
    byRule: byRule.map((rule) => ({
      charged: text(rule.charged),
      name: rule.name,
      net: text(rule.charged - rule.returned),
      rateBp: rule.rateBp,
      returned: text(rule.returned),
    })),
    charged: text(allCharged),
    net: text(allCharged - allBack),
    returned: text(allBack),
    sales: { taxed: counts?.taxed ?? 0, total: counts?.total ?? 0 },
    state: await stateOf(tx, scope),
  };
}

const staff = async (tx: Tx, scope: Scope): Promise<StaffReport> => ({
  rows: await staffRows(tx, scope),
  state: await stateOf(tx, scope),
});

/** What needed a look: payment issues raised in the period, flagged sales, and what is held now. */
async function exceptions(tx: Tx, scope: Scope): Promise<ExceptionsReport> {
  const raised = await tx.$queryRaw<
    { kind: string; open: number; resolved: number }[]
  >`
    SELECT x.kind::text AS kind,
      (count(*) FILTER (WHERE x.status::text = 'OPEN'))::int AS open,
      (count(*) FILTER (WHERE x.status::text <> 'OPEN'))::int AS resolved
    FROM payment_exception x
    WHERE x.business_id = ${scope.businessId}::uuid
      AND ${inTime(scope, Prisma.sql`x.created_at`)}
    GROUP BY 1 ORDER BY 1`;
  const flagged = await tx.$queryRaw<{ flag: string; sales: number }[]>`
    SELECT flag, count(*)::int AS sales
    FROM sale s, unnest(s.flags) AS flag
    WHERE s.business_id = ${scope.businessId}::uuid AND s.status = 'COMPLETED'
      AND ${inDays(scope, Prisma.sql`s.business_date`)}
      AND ${inBranches(scope, Prisma.sql`s.branch_id`)}
    GROUP BY 1 ORDER BY 2 DESC, 1`;
  const held = await tx.syncOp.count({
    where: { businessId: scope.businessId, status: "HELD" },
  });
  return {
    flagged,
    held,
    payments: raised,
    state: await stateOf(tx, scope),
  };
}

/**
 * Records that a report is being taken out of Omari, before it is: who,
 * which report, which days, and how. The same rule as reading it decides
 * who may.
 */
export const recordExport = (
  session: Session,
  businessId: string,
  name: ReportName,
  taken: {
    branchId?: string;
    format: "CSV" | "PRINT";
    from: string;
    to: string;
  },
): Promise<void> =>
  withActor(
    session,
    businessId,
    reportInfo(name).permission,
    async (tx, actor) => {
      if (!mayOpenReport(actor, name))
        throw new AppError("FORBIDDEN", `${actor.role} may not open ${name}`);
      if (
        taken.branchId &&
        actor.branches !== "ALL" &&
        !actor.branches.includes(taken.branchId)
      )
        throw new AppError("FORBIDDEN", "outside the member's branches");
      await writeAudit(tx, {
        action: "report.exported",
        actor: { id: actor.personId, type: "PERSON" },
        after: { ...taken, report: name },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
      });
    },
  );

const RUN: {
  [K in ReportName]: (tx: Tx, scope: Scope) => Promise<Reports[K]>;
} = {
  credit,
  customers,
  daily,
  exceptions,
  payments,
  products,
  profit,
  sales,
  staff,
  stock,
  tax,
};

/**
 * One report for a period (design 7.24). The reader's role must be one
 * that may open it, and a branch they name must be one they work in;
 * with none named they see the branches they work in, added together.
 */
export const readReport = <K extends ReportName>(
  session: Session,
  businessId: string,
  name: K,
  period: ReportPeriod,
): Promise<Reports[K]> =>
  withActor(
    session,
    businessId,
    reportInfo(name).permission,
    async (tx, actor) => {
      if (!mayOpenReport(actor, name))
        throw new AppError("FORBIDDEN", `${actor.role} may not open ${name}`);
      if (
        period.branchId &&
        actor.branches !== "ALL" &&
        !actor.branches.includes(period.branchId)
      )
        throw new AppError("FORBIDDEN", "outside the member's branches");
      const scope: Scope = {
        actor,
        branches: period.branchId
          ? [period.branchId]
          : actor.branches === "ALL"
            ? null
            : [...actor.branches],
        businessId,
        from: period.from,
        to: period.to,
      };
      return RUN[name](tx, scope);
    },
    20_000,
  );
