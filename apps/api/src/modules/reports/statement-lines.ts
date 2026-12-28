import {
  creditEntryWord,
  type CreditEntryType,
  methodWord,
  type RefundMethod,
  refundWord,
  type ReturnReason,
  returnReasonWord,
  type StatementLine,
  type StatementSection,
  type StatementSummary,
  type TenderMethod,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import type { Tx } from "../../platform/db";
import { FILE_PAGE } from "../../platform/page-size";

/*
 * What a statement is made of. Each section is one query with the same
 * columns, and its lines, its totals and its days are all read through that
 * query, so what is printed always adds up to what is confirmed.
 */

/** What a statement covers. */
export interface Cover {
  /** The branches; none is the whole business. */
  branches: string[];
  businessId: string;
  /** Records written after this are left out, so one made earlier still reads the same. */
  cut: Date;
  from: string;
  to: string;
}

const { sql } = Prisma;
const days = (cover: Cover, column: Prisma.Sql) =>
  sql`${column} >= ${cover.from}::date AND ${column} <= ${cover.to}::date`;
const time = (cover: Cover, column: Prisma.Sql) =>
  sql`${column} >= ${cover.from}::date AND ${column} < ${cover.to}::date + interval '1 day'`;
const branch = (cover: Cover, column: Prisma.Sql) =>
  cover.branches.length === 0
    ? sql`TRUE`
    : sql`${column} = ANY(${cover.branches}::uuid[])`;

/** The sales a statement counts: finished, and with Omari by the time it was made. */
const sold = (cover: Cover) => sql`
  s.business_id = ${cover.businessId}::uuid AND s.status = 'COMPLETED'
  AND ${days(cover, sql`s.business_date`)} AND ${branch(cover, sql`s.branch_id`)}
  AND s.received_at <= ${cover.cut}
  AND COALESCE(s.completed_at, s.received_at) <= ${cover.cut}`;

/** The entries of the credit book a statement counts. */
const booked = (cover: Cover) => sql`
  e.business_id = ${cover.businessId}::uuid
  AND ${time(cover, sql`e.occurred_at`)} AND e.created_at <= ${cover.cut}`;

/** Each section as rows of one shape. */
const QUERIES: Record<StatementSection, (cover: Cover) => Prisma.Sql> = {
  credit: (cover) => sql`
    SELECT e.id, e.occurred_at AS at, e.occurred_at::date AS day,
      e.type::text AS what, c.name AS who, NULL::text AS how,
      COALESCE(s.number, e.note) AS reference, NULL::boolean AS verified, e.amount
    FROM credit_entry e
    JOIN customer c ON c.business_id = e.business_id AND c.id = e.customer_id
    LEFT JOIN sale s ON s.business_id = e.business_id AND s.id = e.sale_id
    WHERE ${booked(cover)} AND ${cover.branches.length === 0 ? sql`TRUE` : sql`FALSE`}`,
  expenses: (cover) => sql`
    SELECT x.id, x.created_at AS at, x.spent_on AS day, g.name::text AS what,
      NULL::text AS who, NULL::text AS how, x.note::text AS reference,
      NULL::boolean AS verified, x.amount
    FROM expense x
    JOIN expense_category g ON g.business_id = x.business_id AND g.id = x.category_id
    WHERE x.business_id = ${cover.businessId}::uuid AND x.deleted_at IS NULL
      AND ${days(cover, sql`x.spent_on`)} AND ${branch(cover, sql`x.branch_id`)}
      AND x.created_at <= ${cover.cut}`,
  failed: (cover) => sql`
    SELECT a.id, a.initiated_at AS at, a.initiated_at::date AS day,
      CASE WHEN s.id IS NULL THEN 'Credit, link ' || r.number ELSE 'Sale ' || s.number END AS what,
      NULL::text AS who, a.payer_network::text AS how,
      a.failure_code::text AS reference, NULL::boolean AS verified, a.amount
    FROM payment_attempt a
    LEFT JOIN sale_tender t ON t.business_id = a.business_id AND t.id = a.tender_id
    LEFT JOIN sale s ON s.business_id = t.business_id AND s.id = t.sale_id
    LEFT JOIN credit_repayment r ON r.business_id = a.business_id AND r.id = a.repayment_id
    WHERE a.business_id = ${cover.businessId}::uuid
      AND a.status IN ('FAILED', 'REVERSED') AND a.purpose::text <> 'PLATFORM'
      AND ${time(cover, sql`a.initiated_at`)} AND ${branch(cover, sql`s.branch_id`)}
      AND a.initiated_at <= ${cover.cut}`,
  purchases: (cover) => sql`
    SELECT r.id, r.received_at AS at,
      COALESCE(r.received_on, r.received_at::date) AS day,
      (SELECT string_agg(p.name || COALESCE(', ' || v.name, ''), '; ' ORDER BY l.position)
        FROM stock_receipt_line l
        JOIN variant v ON v.business_id = l.business_id AND v.id = l.variant_id
        JOIN product p ON p.business_id = v.business_id AND p.id = v.product_id
        WHERE l.business_id = r.business_id AND l.receipt_id = r.id) AS what,
      r.supplier::text AS who,
      CASE WHEN r.paid > 0 THEN
        COALESCE(r.paid_by, 'OTHER') || ' ' || to_char(r.paid / 100.0, 'FM999,999,999,990.00')
      END AS how,
      r.reference::text AS reference, NULL::boolean AS verified,
      (SELECT sum(round(l.cost * l.count / 1000.0))::bigint
        FROM stock_receipt_line l
        WHERE l.business_id = r.business_id AND l.receipt_id = r.id) AS amount
    FROM stock_receipt r
    WHERE ${delivered(cover)}`,
  received: (cover) => sql`
    SELECT t.id, s.occurred_at AS at, s.business_date AS day,
      'Sale ' || s.number AS what, c.name::text AS who, t.method::text AS how,
      t.reference::text AS reference,
      (t.evidence_class = 'PROVIDER_VERIFIED') AS verified, t.amount
    FROM sale s
    JOIN sale_tender t ON t.business_id = s.business_id AND t.sale_id = s.id
    LEFT JOIN customer c ON c.business_id = s.business_id AND c.id = s.customer_id
    WHERE ${sold(cover)} AND t.status = 'CONFIRMED' AND t.method <> 'CREDIT'
    UNION ALL
    SELECT e.id, e.occurred_at, e.occurred_at::date, 'Credit paid back',
      c.name::text, 'PAID_BACK', e.note::text,
      (e.evidence_class = 'PROVIDER_VERIFIED'), -e.amount
    FROM credit_entry e
    JOIN customer c ON c.business_id = e.business_id AND c.id = e.customer_id
    WHERE ${booked(cover)} AND e.type = 'PAYMENT'
      AND ${cover.branches.length === 0 ? sql`TRUE` : sql`FALSE`}`,
  returns: (cover) => sql`
    SELECT r.id, r.created_at AS at, r.created_at::date AS day,
      'Sale ' || s.number || COALESCE(': ' ||
        (SELECT string_agg(l.name_snapshot, '; ' ORDER BY b.id)
          FROM sale_return_line b
          JOIN sale_line l ON l.business_id = b.business_id AND l.id = b.sale_line_id
          WHERE b.business_id = r.business_id AND b.return_id = r.id), '') AS what,
      NULL::text AS who,
      (SELECT string_agg(DISTINCT f.method::text, ',') FROM refund f
        WHERE f.business_id = r.business_id AND f.return_id = r.id) AS how,
      r.reason::text AS reference, NULL::boolean AS verified, r.total AS amount
    FROM sale_return r
    JOIN sale s ON s.business_id = r.business_id AND s.id = r.sale_id
    WHERE ${returned(cover)}`,
  sales: (cover) => sql`
    SELECT s.id, s.occurred_at AS at, s.business_date AS day,
      COALESCE((SELECT string_agg(l.name_snapshot, '; ' ORDER BY l.id) FROM sale_line l
        WHERE l.business_id = s.business_id AND l.sale_id = s.id), s.note) AS what,
      c.name::text AS who,
      (SELECT string_agg(DISTINCT t.method::text, ',') FROM sale_tender t
        WHERE t.business_id = s.business_id AND t.sale_id = s.id
          AND t.status = 'CONFIRMED') AS how,
      s.number::text AS reference, NULL::boolean AS verified, s.total AS amount
    FROM sale s
    LEFT JOIN customer c ON c.business_id = s.business_id AND c.id = s.customer_id
    WHERE ${sold(cover)}`,
};

function delivered(cover: Cover) {
  return sql`r.business_id = ${cover.businessId}::uuid
    AND ${days(cover, sql`COALESCE(r.received_on, r.received_at::date)`)}
    AND ${branch(cover, sql`r.branch_id`)} AND r.received_at <= ${cover.cut}`;
}
function returned(cover: Cover) {
  return sql`r.business_id = ${cover.businessId}::uuid
    AND ${time(cover, sql`r.created_at`)} AND ${branch(cover, sql`r.branch_id`)}
    AND r.created_at <= ${cover.cut}`;
}

interface Row {
  amount: bigint | null;
  at: Date;
  day: Date;
  how: null | string;
  reference: null | string;
  verified: boolean | null;
  what: null | string;
  who: null | string;
}

const each = (codes: null | string, word: (code: string) => string) =>
  codes ? [...new Set(codes.split(",").map(word))].join(", ") : null;
const PAID_BY: Record<string, string> = {
  BANK: "Bank",
  CASH: "Cash",
  MOMO: "Mobile money",
  OTHER: "Paid",
};
const NETWORKS: Record<string, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};
const FAILURES: Record<string, string> = {
  DECLINED: "Declined",
  NOT_APPROVED: "The customer did not approve it",
  NOT_FOUND: "It never reached the provider",
  REFUNDED: "Given back by the provider",
  REFUSED: "Refused by the provider",
};
/** "insufficient_funds" as "Insufficient funds". */
const plain = (code: string) => {
  const words = code.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
/** "Milo 400g, piece" is a Milo 400g; a carton stays a carton. */
const goods = (names: null | string) =>
  names?.replace(/, piece(?=;|$)/g, "") ?? null;
/** How a payment was made. The scan and the short code are both mobile money. */
export const wayWord = (how: string, verified: boolean): string =>
  how === "PAID_BACK"
    ? verified
      ? "Mobile money, for credit"
      : "Paid to the shop, for credit"
    : verified
      ? "Mobile money"
      : methodWord(how as TenderMethod);

/** The codes of a line put into words. */
const WORDS: Record<StatementSection, (row: Row) => Partial<Row>> = {
  credit: ({ what }) => ({ what: creditEntryWord(what as CreditEntryType) }),
  expenses: () => ({}),
  failed: ({ how, reference }) => ({
    how: how && (NETWORKS[how] ?? how),
    reference: reference
      ? (FAILURES[reference] ?? plain(reference))
      : "No reason given",
  }),
  purchases: ({ how, what }) => ({
    how: how?.replace(/^\w+/, (code) => PAID_BY[code] ?? "Paid") ?? null,
    what: goods(what),
  }),
  received: ({ how, verified }) => ({
    how: how && wayWord(how, verified === true),
  }),
  returns: ({ how, reference, what }) => ({
    how: each(how, (code) => refundWord(code as RefundMethod)),
    reference: returnReasonWord(reference as ReturnReason),
    what: goods(what),
  }),
  sales: ({ how, what }) => ({
    how: each(how, (code) => methodWord(code as TenderMethod)),
    what: goods(what) ?? "Not recorded",
  }),
};

/**
 * A customer kept by their number has no name to give: customers' numbers
 * leave Omari only by the owner's own customer export.
 */
const nameOf = (who: null | string) =>
  who === null || /\p{L}/u.test(who) ? who : "No name";

/**
 * A section's lines in the order they happened, so many at a time. Read
 * through a cursor: the query runs once however long the section is, and
 * none of it is held.
 */
export async function* linesOf(
  tx: Tx,
  section: StatementSection,
  cover: Cover,
): AsyncGenerator<StatementLine[]> {
  const cursor = Prisma.raw(`statement_${section}`);
  await tx.$executeRaw`
    DECLARE ${cursor} NO SCROLL CURSOR FOR
    SELECT day, at, what, who, how, reference, verified, amount
    FROM (${QUERIES[section](cover)}) x ORDER BY day, at, id`;
  for (;;) {
    const rows = await tx.$queryRaw<Row[]>`
      FETCH ${Prisma.raw(String(FILE_PAGE))} FROM ${cursor}`;
    if (rows.length > 0)
      yield rows.map((row) => {
        const said = { ...row, ...WORDS[section](row) };
        return {
          amount: said.amount?.toString() ?? null,
          at: said.at.toISOString(),
          day: said.day.toISOString().slice(0, 10),
          how: said.how,
          reference: said.reference,
          verified: said.verified,
          what: said.what,
          who: nameOf(said.who),
        };
      });
    if (rows.length < FILE_PAGE) break;
  }
  await tx.$executeRaw`CLOSE ${cursor}`;
}

/** What each section comes to on each day that has any of it. */
export async function daysOf(
  tx: Tx,
  section: StatementSection,
  cover: Cover,
): Promise<{ amount: bigint; day: string; verified: boolean | null }[]> {
  const rows = await tx.$queryRaw<
    { amount: bigint; day: Date; verified: boolean | null }[]
  >`
    SELECT day, verified, COALESCE(sum(amount), 0)::bigint AS amount
    FROM (${QUERIES[section](cover)}) x GROUP BY day, verified`;
  return rows.map((row) => ({
    ...row,
    day: row.day.toISOString().slice(0, 10),
  }));
}

const text = (value: bigint | null | undefined) => (value ?? 0n).toString();

/** The figures of a statement, worked out from the records themselves. */
export async function summaryOf(
  tx: Tx,
  cover: Cover,
): Promise<StatementSummary> {
  const sum = async (section: StatementSection) => {
    const [row] = await tx.$queryRaw<{ amount: bigint; count: number }[]>`
      SELECT count(*)::int AS count, COALESCE(sum(amount), 0)::bigint AS amount
      FROM (${QUERIES[section](cover)}) x`;
    return { amount: text(row?.amount), count: row?.count ?? 0 };
  };
  const [bought] = await tx.$queryRaw<{ paid: bigint; unpriced: number }[]>`
    SELECT COALESCE(sum(r.paid), 0)::bigint AS paid,
      (count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM stock_receipt_line l
        WHERE l.business_id = r.business_id AND l.receipt_id = r.id
          AND l.cost IS NULL)))::int AS unpriced
    FROM stock_receipt r WHERE ${delivered(cover)}`;
  const [taxed] = await tx.$queryRaw<{ tax: bigint }[]>`
    SELECT COALESCE(sum(s.tax), 0)::bigint AS tax FROM sale s WHERE ${sold(cover)}`;
  const [lent] = await tx.$queryRaw<{ amount: bigint }[]>`
    SELECT COALESCE(sum(t.amount), 0)::bigint AS amount
    FROM sale s
    JOIN sale_tender t ON t.business_id = s.business_id AND t.sale_id = s.id
    WHERE ${sold(cover)} AND t.status = 'CONFIRMED' AND t.method = 'CREDIT'`;
  const [handed] = await tx.$queryRaw<{ amount: bigint }[]>`
    SELECT COALESCE(sum(f.amount), 0)::bigint AS amount
    FROM sale_return r
    JOIN refund f ON f.business_id = r.business_id AND f.return_id = r.id
    WHERE ${returned(cover)} AND f.method <> 'CREDIT_REDUCTION'`;

  const paid = await tx.$queryRaw<
    { amount: bigint; count: number; how: string; verified: boolean }[]
  >`
    SELECT how, verified, count(*)::int AS count, sum(amount)::bigint AS amount
    FROM (${QUERIES.received(cover)}) x GROUP BY how, verified ORDER BY how`;
  // The scan and the short code are one way to pay, so they are added up.
  const ways = new Map<
    string,
    { amount: bigint; count: number; how: string; verified: boolean }
  >();
  for (const row of paid) {
    const how = wayWord(row.how, row.verified);
    const key = `${String(row.verified)} ${how}`;
    const held = ways.get(key);
    ways.set(key, {
      amount: (held?.amount ?? 0n) + row.amount,
      count: (held?.count ?? 0) + row.count,
      how,
      verified: row.verified,
    });
  }
  const word = (verified: boolean) => {
    const mine = [...ways.values()].filter((way) => way.verified === verified);
    return {
      amount: text(mine.reduce((all, way) => all + way.amount, 0n)),
      count: mine.reduce((all, way) => all + way.count, 0),
    };
  };

  let credit: StatementSummary["credit"] = null;
  if (cover.branches.length === 0) {
    const moved = await tx.$queryRaw<{ amount: bigint; what: string }[]>`
      SELECT what, sum(amount)::bigint AS amount
      FROM (${QUERIES.credit(cover)}) x GROUP BY what`;
    const of = (...types: CreditEntryType[]) =>
      moved
        .filter((row) => types.includes(row.what as CreditEntryType))
        .reduce((all, row) => all + row.amount, 0n);
    const [owed] = await tx.$queryRaw<{ amount: bigint }[]>`
      SELECT COALESCE(sum(e.amount), 0)::bigint AS amount FROM credit_entry e
      WHERE e.business_id = ${cover.businessId}::uuid
        AND e.occurred_at < ${cover.to}::date + interval '1 day'
        AND e.created_at <= ${cover.cut}`;
    credit = {
      given: text(of("CHARGE", "OPENING")),
      owed: text(owed?.amount),
      paidBack: text(-of("PAYMENT")),
      returned: text(-of("RETURN")),
      writtenOff: text(-of("WRITE_OFF")),
    };
  }

  return {
    credit,
    expenses: await sum("expenses"),
    failed: await sum("failed"),
    purchases: {
      ...(await sum("purchases")),
      paid: text(bought?.paid),
      unpriced: bought?.unpriced ?? 0,
    },
    received: {
      confirmed: word(true),
      recorded: word(false),
      ways: [...ways.values()]
        .sort(
          (a, b) =>
            Number(b.verified) - Number(a.verified) ||
            a.how.localeCompare(b.how),
        )
        .map((way) => ({ ...way, amount: text(way.amount) })),
    },
    returns: { ...(await sum("returns")), moneyBack: text(handed?.amount) },
    sales: {
      ...(await sum("sales")),
      onCredit: text(lent?.amount),
      tax: text(taxed?.tax),
    },
  };
}
