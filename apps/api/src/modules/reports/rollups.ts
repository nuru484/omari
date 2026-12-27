import { Prisma } from "../../../generated/prisma/client";
import { type Db, opsDb, type Tx } from "../../platform/db";
import { alert } from "../../platform/logging";

/*
 * Rollups (design 5.5). Reports read a branch's day from four small
 * tables, because a month is thousands of sales. Sales arrive late from
 * phones that were offline, so a day is never counted up as things
 * happen: anything that changes it marks the day, and a job works the
 * whole day out again from its sales, returns and expenses. Doing it
 * twice gives the same answer, and a day that was missed heals the next
 * time it is marked. A nightly job works a sample of days out again and
 * says when one differs.
 *
 * All of this runs as omari_ops, across businesses, with the business
 * named in every query.
 */

export interface DayKey {
  branchId: string;
  businessId: string;
  /** The day in Ghana, as YYYY-MM-DD. */
  day: string;
}

/** A sale nobody at a counter made, one a customer started, is kept under this id. */
export const NOBODY = "00000000-0000-0000-0000-000000000000";

const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** Marks a day of a branch to be worked out again. Marked twice, it is worked out once. */
/** The database itself, or a transaction on it. */
type Reader = Db | Tx;

export async function markDirty(db: Reader, key: DayKey): Promise<void> {
  await db.$executeRaw`
    INSERT INTO rollup_dirty (business_id, branch_id, business_date, marked_at)
    VALUES (${key.businessId}::uuid, ${key.branchId}::uuid, ${key.day}::date, now())
    ON CONFLICT (business_id, branch_id, business_date)
    DO UPDATE SET marked_at = now()`;
}

/**
 * Marks every day of every branch that has a sale, a return or an
 * expense on it: for a database that had sales before it had rollups, or
 * to work everything out again. The job then works them out.
 */
export async function markEveryDay(
  scope: { businessId?: string } = {},
  db: Db = opsDb,
): Promise<number> {
  const only = (alias: string) =>
    scope.businessId
      ? Prisma.sql`${Prisma.raw(alias)}.business_id = ${scope.businessId}::uuid`
      : Prisma.sql`TRUE`;
  return db.$executeRaw`
    INSERT INTO rollup_dirty (business_id, branch_id, business_date)
    SELECT s.business_id, s.branch_id, s.business_date FROM sale s
      WHERE s.status = 'COMPLETED' AND ${only("s")}
    UNION
    SELECT r.business_id, r.branch_id, r.created_at::date FROM sale_return r
      WHERE ${only("r")}
    UNION
    SELECT e.business_id, e.branch_id, e.spent_on FROM expense e
      WHERE e.deleted_at IS NULL AND ${only("e")}
    ON CONFLICT (business_id, branch_id, business_date)
    DO UPDATE SET marked_at = now()`;
}

/** The events that change a day's figures. */
export const ROLLUP_EVENTS = [
  "sale.completed",
  "sale.returned",
  "sale.details_attached",
  "expense.recorded",
  "expense.changed",
  "expense.deleted",
] as const;

/**
 * Marks the day an event touches (design 5.5). A sale counts on its
 * business date, a return on the day it was made, an expense on the day
 * it was spent. An event about something that is no longer there marks
 * nothing. Delivered twice, it marks the same day twice, which is once.
 */
export async function dirtyFromEvent(
  event: {
    aggregateId: string;
    businessId: null | string;
    payload: unknown;
    type: string;
  },
  db: Reader = opsDb,
): Promise<DayKey | null> {
  const { businessId } = event;
  if (!businessId) return null;
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  let key: DayKey | null = null;
  if (
    event.type === "sale.completed" ||
    event.type === "sale.details_attached"
  ) {
    const sale = await db.sale.findFirst({
      select: { branchId: true, businessDate: true },
      where: { businessId, id: event.aggregateId },
    });
    key = sale && {
      branchId: sale.branchId,
      businessId,
      day: dayOf(sale.businessDate),
    };
  } else if (event.type === "sale.returned") {
    const back = await db.saleReturn.findFirst({
      select: { branchId: true, createdAt: true },
      where: { businessId, id: String(payload.returnId) },
    });
    key = back && {
      branchId: back.branchId,
      businessId,
      day: dayOf(back.createdAt),
    };
  } else if (event.type.startsWith("expense.")) {
    const { branchId, day } = payload;
    if (typeof branchId === "string" && typeof day === "string")
      key = { branchId, businessId, day };
  }
  if (key) await markDirty(db, key);
  return key;
}

export interface DayRollups {
  branch: Omit<
    Prisma.DailyBranchRollupCreateManyInput,
    "branchId" | "businessDate" | "businessId" | "computedAt"
  >;
  products: Omit<
    Prisma.DailyProductRollupCreateManyInput,
    "branchId" | "businessDate" | "businessId"
  >[];
  staff: Omit<
    Prisma.DailyStaffRollupCreateManyInput,
    "branchId" | "businessDate" | "businessId"
  >[];
  tenders: Omit<
    Prisma.DailyTenderRollupCreateManyInput,
    "branchId" | "businessDate" | "businessId"
  >[];
}

/**
 * A branch's day worked out from source: its completed sales by business
 * date, the returns made that day, and the expenses spent that day.
 * Nothing here reads a rollup.
 */
export async function computeDay(db: Reader, key: DayKey): Promise<DayRollups> {
  const { branchId, businessId, day } = key;
  // The sales of the day: every query below starts from them.
  const sold = Prisma.sql`
    FROM sale s
    WHERE s.business_id = ${businessId}::uuid AND s.branch_id = ${branchId}::uuid
      AND s.business_date = ${day}::date AND s.status = 'COMPLETED'`;
  const made = Prisma.sql`
    r.business_id = ${businessId}::uuid AND r.branch_id = ${branchId}::uuid
    AND r.created_at >= ${day}::date
    AND r.created_at < ${day}::date + interval '1 day'`;

  const [sales] = await db.$queryRaw<
    {
      detailed: bigint;
      flagged: number;
      sales: number;
      tax: bigint;
      total: bigint;
    }[]
  >`
    SELECT count(*)::int AS sales,
      coalesce(sum(s.total), 0)::bigint AS total,
      coalesce(sum(s.tax), 0)::bigint AS tax,
      (count(*) FILTER (WHERE cardinality(s.flags) > 0))::int AS flagged,
      coalesce(sum(s.total) FILTER (WHERE EXISTS (
        SELECT 1 FROM sale_line l
        WHERE l.business_id = s.business_id AND l.sale_id = s.id)), 0)::bigint AS detailed
    ${sold}`;
  // What each line cost is its cost a base unit times what left, rounded
  // to the pesewa a line, as the cost is valued everywhere else.
  const lines = await db.$queryRaw<
    {
      cost: bigint;
      costed: bigint;
      discount: bigint;
      quantity: bigint;
      revenue: bigint;
      variant_id: string;
    }[]
  >`
    SELECT l.variant_id,
      sum(l.quantity)::bigint AS quantity,
      sum(l.line_total)::bigint AS revenue,
      sum(l.discount)::bigint AS discount,
      coalesce(sum((l.cost_snapshot * l.quantity + 500000) / 1000000)
        FILTER (WHERE l.cost_snapshot IS NOT NULL), 0)::bigint AS cost,
      coalesce(sum(l.line_total)
        FILTER (WHERE l.cost_snapshot IS NOT NULL), 0)::bigint AS costed
    FROM sale_line l
    JOIN sale s ON s.business_id = l.business_id AND s.id = l.sale_id
    WHERE s.business_id = ${businessId}::uuid AND s.branch_id = ${branchId}::uuid
      AND s.business_date = ${day}::date AND s.status = 'COMPLETED'
    GROUP BY l.variant_id`;
  const tenders = await db.$queryRaw<
    {
      amount: bigint;
      count: number;
      evidence_class: "MERCHANT_REPORTED" | "PROVIDER_VERIFIED";
      method: "CASH" | "CREDIT" | "EXTERNAL" | "QR" | "USSD";
    }[]
  >`
    SELECT t.method::text AS method, t.evidence_class::text AS evidence_class,
      count(*)::int AS count, sum(t.amount)::bigint AS amount
    FROM sale_tender t
    JOIN sale s ON s.business_id = t.business_id AND s.id = t.sale_id
    WHERE s.business_id = ${businessId}::uuid AND s.branch_id = ${branchId}::uuid
      AND s.business_date = ${day}::date AND s.status = 'COMPLETED'
      AND t.status = 'CONFIRMED'
    GROUP BY 1, 2`;
  const sellers = await db.$queryRaw<
    { discount: bigint; membership_id: string; sales: number; total: bigint }[]
  >`
    SELECT coalesce(s.created_by, ${NOBODY}::uuid) AS membership_id,
      count(*)::int AS sales, sum(s.total)::bigint AS total,
      coalesce(sum((SELECT sum(l.discount) FROM sale_line l
        WHERE l.business_id = s.business_id AND l.sale_id = s.id)), 0)::bigint AS discount
    ${sold}
    GROUP BY 1`;
  const backBy = await db.$queryRaw<
    { membership_id: string; returned: bigint; returns: number; tax: bigint }[]
  >`
    SELECT r.created_by AS membership_id, count(*)::int AS returns,
      sum(r.total)::bigint AS returned, sum(r.tax)::bigint AS tax
    FROM sale_return r WHERE ${made}
    GROUP BY 1`;
  const backOf = await db.$queryRaw<
    { amount: bigint; quantity: bigint; variant_id: string }[]
  >`
    SELECT l.variant_id, sum(rl.base_quantity)::bigint AS quantity,
      sum(rl.amount)::bigint AS amount
    FROM sale_return_line rl
    JOIN sale_return r ON r.business_id = rl.business_id AND r.id = rl.return_id
    JOIN sale_line l ON l.business_id = rl.business_id AND l.id = rl.sale_line_id
    WHERE ${made}
    GROUP BY l.variant_id`;
  const [spent] = await db.$queryRaw<{ amount: bigint; count: number }[]>`
    SELECT count(*)::int AS count, coalesce(sum(e.amount), 0)::bigint AS amount
    FROM expense e
    WHERE e.business_id = ${businessId}::uuid AND e.branch_id = ${branchId}::uuid
      AND e.spent_on = ${day}::date AND e.deleted_at IS NULL`;

  const paid = (pick: (row: (typeof tenders)[number]) => boolean): bigint =>
    tenders.filter(pick).reduce((sum, row) => sum + row.amount, 0n);
  const all = <T>(rows: T[], pick: (row: T) => bigint): bigint =>
    rows.reduce((sum, row) => sum + pick(row), 0n);
  const variants = [
    ...new Set([...lines, ...backOf].map((row) => row.variant_id)),
  ].sort();
  const lineOf = new Map(lines.map((row) => [row.variant_id, row]));
  const backOfVariant = new Map(backOf.map((row) => [row.variant_id, row]));
  const members = [
    ...new Set([...sellers, ...backBy].map((row) => row.membership_id)),
  ].sort();
  return {
    branch: {
      cost: all(lines, (row) => row.cost),
      costed: all(lines, (row) => row.costed),
      credit: paid((row) => row.method === "CREDIT"),
      detailed: sales?.detailed ?? 0n,
      discount: all(lines, (row) => row.discount),
      expenseCount: spent?.count ?? 0,
      expenses: spent?.amount ?? 0n,
      flagged: sales?.flagged ?? 0,
      reported: paid(
        (row) =>
          row.evidence_class === "MERCHANT_REPORTED" && row.method !== "CREDIT",
      ),
      returned: all(backBy, (row) => row.returned),
      returnedTax: all(backBy, (row) => row.tax),
      returns: backBy.reduce((sum, row) => sum + row.returns, 0),
      sales: sales?.sales ?? 0,
      tax: sales?.tax ?? 0n,
      total: sales?.total ?? 0n,
      verified: paid((row) => row.evidence_class === "PROVIDER_VERIFIED"),
    },
    products: variants.map((variantId) => {
      const line = lineOf.get(variantId);
      const back = backOfVariant.get(variantId);
      return {
        cost: line?.cost ?? 0n,
        costed: line?.costed ?? 0n,
        discount: line?.discount ?? 0n,
        quantity: line?.quantity ?? 0n,
        returnedAmount: back?.amount ?? 0n,
        returnedQuantity: back?.quantity ?? 0n,
        revenue: line?.revenue ?? 0n,
        variantId,
      };
    }),
    staff: members.map((membershipId) => {
      const seller = sellers.find((row) => row.membership_id === membershipId);
      const back = backBy.find((row) => row.membership_id === membershipId);
      return {
        discount: seller?.discount ?? 0n,
        membershipId,
        returned: back?.returned ?? 0n,
        returns: back?.returns ?? 0,
        sales: seller?.sales ?? 0,
        total: seller?.total ?? 0n,
      };
    }),
    tenders: tenders
      .map((row) => ({
        amount: row.amount,
        count: row.count,
        evidenceClass: row.evidence_class,
        method: row.method,
      }))
      .sort((a, b) =>
        `${a.method}${a.evidenceClass}`.localeCompare(
          `${b.method}${b.evidenceClass}`,
        ),
      ),
  };
}

/** Whether a day has nothing at all on it: such a day keeps no rollup rows. */
const empty = (day: DayRollups): boolean =>
  day.branch.sales === 0 &&
  day.branch.returns === 0 &&
  day.branch.expenseCount === 0;

/**
 * Works out the marked days again, oldest mark first, each in a
 * transaction of its own that holds the mark: the day's rows are replaced
 * whole and the mark is taken away. A mark another worker holds is
 * skipped.
 */
export async function recomputeRollups(
  limit = 50,
  scope: { businessId?: string } = {},
  db: typeof opsDb = opsDb,
): Promise<{ days: number }> {
  let days = 0;
  for (; days < limit; days++) {
    const done = await db.$transaction(async (tx) => {
      const [mark] = await tx.$queryRaw<
        {
          branch_id: string;
          business_date: Date;
          business_id: string;
        }[]
      >`
        SELECT business_id, branch_id, business_date
        FROM rollup_dirty
        WHERE ${scope.businessId ? Prisma.sql`business_id = ${scope.businessId}::uuid` : Prisma.sql`TRUE`}
        ORDER BY marked_at, business_id, branch_id, business_date
        LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!mark) return false;
      const key: DayKey = {
        branchId: mark.branch_id,
        businessId: mark.business_id,
        day: dayOf(mark.business_date),
      };
      await writeDay(tx, key, await computeDay(tx, key));
      // The mark is held for this transaction: whoever marks the day again
      // waits for it, and then finds no mark and makes a new one.
      await tx.rollupDirty.deleteMany({
        where: {
          branchId: key.branchId,
          businessDate: mark.business_date,
          businessId: key.businessId,
        },
      });
      return true;
    });
    if (!done) break;
  }
  return { days };
}

/** Replaces a day's rollup rows with what was worked out. */
async function writeDay(
  tx: Reader,
  key: DayKey,
  day: DayRollups,
): Promise<void> {
  const at = {
    branchId: key.branchId,
    businessDate: new Date(key.day),
    businessId: key.businessId,
  };
  await tx.dailyBranchRollup.deleteMany({ where: at });
  await tx.dailyProductRollup.deleteMany({ where: at });
  await tx.dailyStaffRollup.deleteMany({ where: at });
  await tx.dailyTenderRollup.deleteMany({ where: at });
  if (empty(day)) return;
  await tx.dailyBranchRollup.create({ data: { ...at, ...day.branch } });
  await tx.dailyProductRollup.createMany({
    data: day.products.map((row) => ({ ...at, ...row })),
  });
  await tx.dailyStaffRollup.createMany({
    data: day.staff.map((row) => ({ ...at, ...row })),
  });
  await tx.dailyTenderRollup.createMany({
    data: day.tenders.map((row) => ({ ...at, ...row })),
  });
}

/** What is kept for a day, in the shape it is worked out in, to compare the two. */
async function keptDay(db: Reader, key: DayKey): Promise<DayRollups | null> {
  const at = {
    branchId: key.branchId,
    businessDate: new Date(key.day),
    businessId: key.businessId,
  };
  // Only the figures: what names the day is the same on every row.
  const omit = {
    branchId: true,
    businessDate: true,
    businessId: true,
  } as const;
  const branch = await db.dailyBranchRollup.findFirst({
    omit: { ...omit, computedAt: true },
    where: at,
  });
  if (!branch) return null;
  return {
    branch,
    products: await db.dailyProductRollup.findMany({
      omit,
      orderBy: { variantId: "asc" },
      where: at,
    }),
    staff: await db.dailyStaffRollup.findMany({
      omit,
      orderBy: { membershipId: "asc" },
      where: at,
    }),
    tenders: (await db.dailyTenderRollup.findMany({ omit, where: at })).sort(
      (a, b) =>
        `${a.method}${a.evidenceClass}`.localeCompare(
          `${b.method}${b.evidenceClass}`,
        ),
    ),
  };
}

/** A value as text that reads the same whatever order its keys were written in. */
const text = (value: unknown): string =>
  JSON.stringify(value, (_key, one: unknown) =>
    typeof one === "bigint"
      ? one.toString()
      : one !== null && typeof one === "object" && !Array.isArray(one)
        ? Object.fromEntries(
            Object.entries(one).sort(([a], [b]) => a.localeCompare(b)),
          )
        : one,
  );

/**
 * The nightly comparison (design 5.5): a sample of the days that have
 * rollups, the newest among them, worked out again from source. A day
 * that is waiting to be worked out is left alone. Any other that differs
 * is reported and marked, so it heals; it is never quietly corrected.
 */
export async function checkRollups(
  sample = 50,
  scope: { businessId?: string } = {},
  db: typeof opsDb = opsDb,
): Promise<{ checked: number; different: number }> {
  const days = await db.$queryRaw<
    { branch_id: string; business_date: Date; business_id: string }[]
  >`
    SELECT r.business_id, r.branch_id, r.business_date
    FROM daily_branch_rollup r
    WHERE ${scope.businessId ? Prisma.sql`r.business_id = ${scope.businessId}::uuid` : Prisma.sql`TRUE`}
      AND NOT EXISTS (SELECT 1 FROM rollup_dirty d
        WHERE d.business_id = r.business_id AND d.branch_id = r.branch_id
          AND d.business_date = r.business_date)
    ORDER BY r.business_date DESC, random()
    LIMIT ${sample}`;
  let different = 0;
  for (const row of days) {
    const key: DayKey = {
      branchId: row.branch_id,
      businessId: row.business_id,
      day: dayOf(row.business_date),
    };
    // One snapshot for both readings, so a sale landing between them is
    // not taken for a difference.
    const [kept, worked] = await db.$transaction(
      async (tx) => [await keptDay(tx, key), await computeDay(tx, key)],
      { isolationLevel: "RepeatableRead" },
    );
    if (kept && text(kept) === text(worked)) continue;
    different++;
    alert("a rollup differs from its source", { ...key });
    await markDirty(db, key);
  }
  return { checked: days.length, different };
}
