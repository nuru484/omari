import {
  AppError,
  localPhone,
  mayMakeStatement,
  newId,
  type PublicStatement,
  proofWord,
  STATEMENT_LETTERS,
  STATEMENT_LINES,
  STATEMENT_SECTIONS,
  STATEMENT_WORDS,
  type StatementDay,
  type StatementDocument,
  type StatementLine,
  type StatementPeriod,
  statementNumber,
  type StatementRow,
  type StatementSection,
  type StatementSummary,
  type StatementView,
} from "@omari/core";
import { randomInt } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type {
  BusinessStatement,
  Prisma,
} from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { type Actor, withActor } from "../../platform/authz";
import { BRAND, toBrand } from "../../platform/brand";
import { env } from "../../platform/config";
import { opsDb, type Tx } from "../../platform/db";
import { pageSize } from "../../platform/page-size";
import { claim } from "../../platform/rate-limit";
import { type Cell, type Sheet, workbook } from "../../platform/xlsx";
import type { ZipFile } from "../../platform/zip";
import { type Cover, daysOf, linesOf, summaryOf } from "./statement-lines";

/*
 * The business statement. Making one works out its figures and keeps them
 * under a number; the worker draws the PDF and the Excel file from the
 * records again (statement-file.usecase.ts), and only while the records
 * still come to the same figures. So nobody can hold a paper that differs from what its
 * number confirms.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

export const VIEW = "report.view_financial";
const TIMEOUT_MS = 120_000;

const asDay = (day: string) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (at: Date) => at.toISOString().slice(0, 10);

function allow(actor: Actor): void {
  if (!mayMakeStatement(actor))
    throw new AppError("FORBIDDEN", `${actor.role} may not make a statement`);
}
/** Whether every branch a statement covers is one the member works in. */
const within = (actor: Actor, branches: readonly string[]): boolean => {
  const mine = actor.branches;
  return (
    mine === "ALL" ||
    (branches.length > 0 && branches.every((id) => mine.includes(id)))
  );
};

const checkUrl = (number: string) =>
  `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/s/${number}`;

const toPublic = (row: BusinessStatement): PublicStatement => ({
  business: row.name,
  covers: row.covers,
  from: dayOf(row.fromDay),
  issuedAt: row.issuedAt.toISOString(),
  number: row.number,
  // Written by `makeStatement` alone, and never changed.
  summary: row.summary as unknown as StatementSummary,
  to: dayOf(row.toDay),
  verified: row.verified,
});

const AUTHOR = {
  author: { select: { name: true, person: { select: { phone: true } } } },
} as const;
interface Authored {
  author: { name: null | string; person: { phone: string } };
}
const authorOf = ({ author }: Authored) =>
  author.name ?? localPhone(author.person.phone);
const toView = (row: Authored & BusinessStatement): StatementView => ({
  ...toPublic(row),
  checkUrl: checkUrl(row.number),
  id: row.id,
  issuedBy: authorOf(row),
});
const toRow = (row: Authored & BusinessStatement): StatementRow => ({
  covers: row.covers,
  from: dayOf(row.fromDay),
  id: row.id,
  issuedAt: row.issuedAt.toISOString(),
  issuedBy: authorOf(row),
  number: row.number,
  to: dayOf(row.toDay),
});

const coverOf = (row: BusinessStatement): Cover => ({
  branches: row.branchIds,
  businessId: row.businessId,
  cut: row.issuedAt,
  from: dayOf(row.fromDay),
  to: dayOf(row.toDay),
});

/** Works out a statement of these days and keeps it under a number of its own. */
export async function makeStatement(
  session: Session,
  businessId: string,
  period: StatementPeriod,
): Promise<StatementView> {
  return withActor(
    session,
    businessId,
    VIEW,
    async (tx, actor) => {
      allow(actor);
      if (!(await claim(`statement:${businessId}`, 20, 600)))
        throw new AppError("RATE_LIMITED", "statements of one business");
      const branches = period.branchId
        ? [period.branchId]
        : actor.branches === "ALL"
          ? []
          : [...actor.branches];
      if (!within(actor, branches))
        throw new AppError("FORBIDDEN", "outside the member's branches");
      const named = await tx.branch.findMany({
        orderBy: { name: "asc" },
        select: { name: true },
        where: { businessId, id: { in: branches } },
      });
      if (named.length !== branches.length)
        throw new AppError("NOT_FOUND", "unknown branch");
      // The database's own clock, which is the one its records are dated by.
      const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT now() AS now`;
      const issuedAt = clock?.now ?? new Date();
      if (period.to > dayOf(issuedAt))
        throw new AppError("VALIDATION_FAILED", "a statement ends by today");
      const business = await tx.business.findUniqueOrThrow({
        select: { name: true, status: true },
        where: { id: businessId },
      });
      const { from, to } = period;
      const cut = issuedAt;
      const row = await tx.businessStatement.create({
        data: {
          branchIds: branches,
          businessId,
          covers:
            named
              .map(({ name }) => name)
              .join(", ")
              .slice(0, 500) || null,
          fromDay: asDay(from),
          id: newId(),
          issuedAt,
          issuedBy: actor.membershipId,
          name: business.name,
          number: Array.from({ length: 12 }, () =>
            STATEMENT_LETTERS.charAt(randomInt(STATEMENT_LETTERS.length)),
          ).join(""),
          summary: (await summaryOf(tx, {
            branches,
            businessId,
            cut,
            from,
            to,
          })) as unknown as Prisma.InputJsonObject,
          toDay: asDay(to),
          verified: business.status === "APPROVED",
        },
        include: AUTHOR,
      });
      await writeAudit(tx, {
        action: "statement.issued",
        actor: { id: actor.personId, type: "PERSON" },
        after: { ...period, number: row.number },
        realm: actor.via,
        resource: { id: row.id, type: "statement" },
      });
      return toView(row);
    },
    TIMEOUT_MS,
  );
}

/** The latest statements of what this member may see. */
export const listStatements = (
  session: Session,
  businessId: string,
): Promise<{ statements: StatementRow[] }> =>
  withActor(session, businessId, VIEW, async (tx, actor) => {
    allow(actor);
    const mine = actor.branches;
    const ids =
      mine === "ALL"
        ? undefined
        : await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM business_statement
            WHERE business_id = ${businessId}::uuid AND branch_ids <> '{}'
              AND branch_ids <@ ${[...mine]}::uuid[]
            ORDER BY issued_at DESC LIMIT ${pageSize()}`;
    const rows = await tx.businessStatement.findMany({
      include: AUTHOR,
      orderBy: { issuedAt: "desc" },
      take: pageSize(),
      where: {
        businessId,
        ...(ids ? { id: { in: ids.map(({ id }) => id) } } : {}),
      },
    });
    return { statements: rows.map(toRow) };
  });

export async function findStatement(tx: Tx, actor: Actor, id: string) {
  allow(actor);
  const row = await tx.businessStatement.findUnique({
    include: AUTHOR,
    where: { businessId_id: { businessId: actor.businessId, id } },
  });
  if (!row || !within(actor, row.branchIds))
    throw new AppError("NOT_FOUND", "unknown statement");
  return row;
}

export const readStatement = (
  session: Session,
  businessId: string,
  id: string,
): Promise<StatementView> =>
  withActor(session, businessId, VIEW, async (tx, actor) =>
    toView(await findStatement(tx, actor, id)),
  );

/** Refuses a statement whose records have since come to something else. */
export async function unchanged(tx: Tx, row: BusinessStatement): Promise<void> {
  const now = await summaryOf(tx, coverOf(row));
  if (!isDeepStrictEqual(now, row.summary))
    throw new AppError("STATEMENT_CHANGED", `statement ${row.id}`);
}

/** How many lines a statement has in all. */
const linesIn = ({ credit, ...one }: StatementSummary, creditLines: number) =>
  one.expenses.count +
  one.failed.count +
  one.purchases.count +
  one.received.confirmed.count +
  one.received.recorded.count +
  one.returns.count +
  one.sales.count +
  (credit ? creditLines : 0);

/** Each day of a statement and what every section came to on it. */
async function dayTable(tx: Tx, cover: Cover): Promise<StatementDay[]> {
  type Figures = Record<Exclude<keyof StatementDay, "day">, bigint>;
  const table = new Map<string, Figures>();
  for (const section of STATEMENT_SECTIONS) {
    if (section === "credit") continue;
    for (const row of await daysOf(tx, section, cover)) {
      const day = table.get(row.day) ?? {
        confirmed: 0n,
        expenses: 0n,
        failed: 0n,
        purchases: 0n,
        recorded: 0n,
        returns: 0n,
        sales: 0n,
      };
      table.set(row.day, day);
      day[
        section === "received"
          ? row.verified
            ? "confirmed"
            : "recorded"
          : section
      ] += row.amount;
    }
  }
  return [...table]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, sums]) => ({
      confirmed: sums.confirmed.toString(),
      day,
      expenses: sums.expenses.toString(),
      failed: sums.failed.toString(),
      purchases: sums.purchases.toString(),
      recorded: sums.recorded.toString(),
      returns: sums.returns.toString(),
      sales: sums.sales.toString(),
    }));
}

/** What the printed statement is drawn from. */
export async function drawnFrom(
  tx: Tx,
  { id }: { id: string },
): Promise<StatementDocument & { logoKey: null | string }> {
  const row = await tx.businessStatement.findFirstOrThrow({
    include: AUTHOR,
    where: { id },
  });
  const cover = coverOf(row);
  const view = toView(row);
  const { businessId } = row;
  const business = await tx.business.findUniqueOrThrow({
    select: { ...BRAND, tin: true },
    where: { id: businessId },
  });
  // Where it is: the one branch covered, or the only one there is.
  const branches = await tx.branch.findMany({
    select: { digitalAddress: true, location: true },
    take: 2,
    where: {
      businessId,
      ...(row.branchIds.length > 0
        ? { id: { in: row.branchIds } }
        : { status: "OPEN" }),
    },
  });
  const [only] = branches;
  const creditLines =
    row.branchIds.length > 0
      ? 0
      : await tx.creditEntry.count({
          where: {
            businessId,
            createdAt: { lte: row.issuedAt },
            occurredAt: {
              gte: row.fromDay,
              lt: new Date(row.toDay.getTime() + 86_400_000),
            },
          },
        });
  let lines: StatementDocument["lines"] = null;
  if (linesIn(view.summary, creditLines) <= STATEMENT_LINES) {
    lines = {
      credit: [],
      expenses: [],
      failed: [],
      purchases: [],
      received: [],
      returns: [],
      sales: [],
    };
    for (const section of STATEMENT_SECTIONS)
      for await (const page of linesOf(tx, section, cover))
        lines[section].push(...page);
  }
  return {
    ...view,
    brand: toBrand(business),
    days: lines ? null : await dayTable(tx, cover),
    lines,
    logoKey: business.logoKey,
    location:
      branches.length === 1 && only
        ? [only.location, only.digitalAddress].filter(Boolean).join(", ") ||
          null
        : null,
    tin: business.tin,
  };
}

const PARTS = ["what", "who", "how", "reference", "verified"] as const;
const WIDTH = { how: 24, reference: 26, verified: 27, what: 46, who: 24 };
const money = (pesewas: string): Cell => ({ pesewas: BigInt(pesewas) });

/** The columns a section uses, in order. */
const partsOf = (section: StatementSection) =>
  PARTS.filter((part) => STATEMENT_WORDS[section].heads[part]);
const sheetOf = (section: StatementSection): Sheet => ({
  head: [
    "Date",
    ...partsOf(section).map(
      (part) => STATEMENT_WORDS[section].heads[part] ?? "",
    ),
    "Amount (GHS)",
  ],
  name: STATEMENT_WORDS[section].title,
  widths: [19, ...partsOf(section).map((part) => WIDTH[part]), 15],
});
const cellsOf = (section: StatementSection, line: StatementLine): Cell[] => [
  STATEMENT_WORDS[section].timed ? new Date(line.at) : line.day,
  ...partsOf(section).map((part) =>
    part === "verified" ? proofWord(line.verified === true) : line[part],
  ),
  line.amount === null ? "Cost not recorded" : money(line.amount),
];

const SUMMARY: Sheet = {
  head: ["Statement", "How many", "Amount (GHS)"],
  name: "Summary",
  widths: [52, 28, 18],
};
function summaryRows(one: StatementView): Cell[][] {
  const { credit, expenses, failed, purchases, received, returns, sales } =
    one.summary;
  const fact = (label: string, value: string): Cell[] => [label, value, null];
  const sum = (label: string, count: null | number, amount: string): Cell[] => [
    label,
    count,
    money(amount),
  ];
  return [
    fact("Business", one.business),
    fact("Branches", one.covers ?? "All branches"),
    fact("From", one.from),
    fact("To", one.to),
    fact("Statement number", statementNumber(one.number)),
    fact("Check it at", one.checkUrl),
    fact(
      "Business verified by Omari",
      one.verified ? "Yes" : "Not when this was made",
    ),
    [],
    sum("Purchases", purchases.count, purchases.amount),
    sum("Paid to suppliers on the day", null, purchases.paid),
    ["Deliveries with a cost not recorded", purchases.unpriced, null],
    sum("Sales", sales.count, sales.amount),
    sum("Of that, sold on credit", null, sales.onCredit),
    sum("Of that, tax", null, sales.tax),
    [],
    sum(
      "Payments received, confirmed by mobile money",
      received.confirmed.count,
      received.confirmed.amount,
    ),
    sum(
      "Payments received, recorded by the shop",
      received.recorded.count,
      received.recorded.amount,
    ),
    sum("Payments that failed", failed.count, failed.amount),
    [],
    sum("Returns", returns.count, returns.amount),
    sum("Of that, money handed back", null, returns.moneyBack),
    sum("Expenses", expenses.count, expenses.amount),
    ...(credit
      ? [
          sum("Put on credit", null, credit.given),
          sum("Credit paid back", null, credit.paidBack),
          sum("Credit taken off by returns", null, credit.returned),
          sum("Credit written off", null, credit.writtenOff),
          sum("Owed by customers at the end", null, credit.owed),
        ]
      : []),
  ];
}

/** The statement as an Excel file, with every line however many there are. */
export async function statementExcel(
  tx: Tx,
  { id }: { id: string },
): Promise<ZipFile> {
  const row = await tx.businessStatement.findFirstOrThrow({
    include: AUTHOR,
    where: { id },
  });
  const sections = STATEMENT_SECTIONS.filter(
    (section) => section !== "credit" || row.branchIds.length === 0,
  );
  return workbook([SUMMARY, ...sections.map(sheetOf)], async (add) => {
    await add(SUMMARY.name, summaryRows(toView(row)));
    for (const section of sections)
      for await (const page of linesOf(tx, section, coverOf(row)))
        await add(
          STATEMENT_WORDS[section].title,
          page.map((line) => cellsOf(section, line)),
        );
  });
}

/** What a statement's number confirms, to whoever holds it: no customer is in it. */
export async function checkStatement(
  number: string,
  address: string,
): Promise<PublicStatement> {
  if (!(await claim(`statement-check:${address}`, 30, 60)))
    throw new AppError("RATE_LIMITED", "statement numbers from one address");
  const row = await opsDb.businessStatement.findUnique({ where: { number } });
  if (!row) throw new AppError("NOT_FOUND", "unknown statement");
  return toPublic(row);
}
