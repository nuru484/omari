import {
  AppError,
  localPhone,
  methodWord,
  Quantity,
  type TenderMethod,
  zHistoryPeriod,
  zId,
} from "@omari/core";
import { z } from "zod";

import { writeAudit } from "../../platform/audit";
import { claim } from "../../platform/rate-limit";
import {
  AUDIENCES,
  signAccessToken,
  verifyAccessToken,
} from "../../platform/auth";
import { type Actor, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { type Cell, type Sheet, workbook } from "../../platform/xlsx";

/*
 * A business's sales history as an Excel file: every sale, what was in it
 * and every payment, for a bank or an accountant to check line by line.
 * Each payment says whose word it is: the mobile money provider's, or the
 * shop's own. Omari never lets the two be mistaken for each other.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

type Period = z.infer<typeof zHistoryPeriod>;

/** Long enough to press Download, and no longer. */
const LINK_SECONDS = 10 * 60;
const PAGE = 5000;
const TIMEOUT_MS = 60_000;
const DAY_MS = 86_400_000;

const money = (pesewas: bigint): Cell => ({ pesewas });
/** "Milo 400g, piece" is a Milo 400g; a carton stays a carton. */
const item = (name: string): string => name.replace(/, piece$/, "");
const proof = (evidence: "MERCHANT_REPORTED" | "PROVIDER_VERIFIED"): string =>
  evidence === "PROVIDER_VERIFIED"
    ? "Confirmed by mobile money"
    : "Recorded by the shop";

/** The branches to read: null for all. Refuses one the member does not work in. */
function branchesOf(actor: Actor, branchId?: string): null | string[] {
  if (!branchId) return actor.branches === "ALL" ? null : [...actor.branches];
  if (actor.branches !== "ALL" && !actor.branches.includes(branchId))
    throw new AppError("FORBIDDEN", "outside the member's branches");
  return [branchId];
}

/** Every row of a table that is read by id, a page at a time. */
async function all<T extends { id: string }>(
  read: (page: { AND: { id?: { gt: string } }; take: number }) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const last = rows.at(-1)?.id;
    const page = await read({
      AND: last ? { id: { gt: last } } : {},
      take: PAGE,
    });
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

interface Month {
  cash: bigint;
  credit: bigint;
  givenBack: bigint;
  mobile: bigint;
  paidBack: bigint;
  sales: number;
  sold: bigint;
  transfers: bigint;
}

async function sheets(
  tx: Tx,
  branches: null | string[],
  period: Period,
): Promise<Sheet[]> {
  const from = new Date(`${period.from}T00:00:00.000Z`);
  const last = new Date(`${period.to}T00:00:00.000Z`);
  // Ghana keeps UTC all year, so a day there is a day here.
  const during = { gte: from, lt: new Date(last.getTime() + DAY_MS) };
  const inBranch = branches ? { branchId: { in: branches } } : {};
  const orderBy = { id: "asc" as const };
  const member = {
    select: { name: true, person: { select: { phone: true } } },
  };
  const customer = { select: { name: true } };

  const sales = await all(({ AND, take }) =>
    tx.sale.findMany({
      include: {
        branch: { select: { name: true } },
        customer,
        lines: { orderBy },
        seller: member,
        tenders: { orderBy, where: { status: "CONFIRMED" } },
      },
      orderBy,
      take,
      where: {
        AND,
        ...inBranch,
        businessDate: { gte: from, lte: last },
        status: "COMPLETED",
      },
    }),
  );
  sales.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  // Money handed back. Taking it off what a customer owes moves no money.
  const refunds = await all(({ AND, take }) =>
    tx.refund.findMany({
      include: {
        return: {
          include: { sale: { select: { customer, number: true } } },
        },
      },
      orderBy,
      take,
      where: {
        AND,
        method: { not: "CREDIT_REDUCTION" },
        return: { createdAt: during, sale: inBranch },
      },
    }),
  );
  // What customers paid back belongs to no branch, so it is left out of
  // the history of one.
  const repaid = branches
    ? []
    : await all(({ AND, take }) =>
        tx.creditEntry.findMany({
          include: { customer },
          orderBy,
          take,
          where: { AND, occurredAt: during, type: "PAYMENT" },
        }),
      );

  const months = new Map<string, Month>();
  const month = (at: Date): Month => {
    const key = at.toISOString().slice(0, 7);
    const found = months.get(key) ?? {
      cash: 0n,
      credit: 0n,
      givenBack: 0n,
      mobile: 0n,
      paidBack: 0n,
      sales: 0,
      sold: 0n,
      transfers: 0n,
    };
    months.set(key, found);
    return found;
  };
  // Taking customers' numbers out is the owner's alone, by the customer
  // export. One kept by their number has no other name to give here.
  const who = (one: null | { name: string }): string =>
    !one ? "" : /\p{L}/u.test(one.name) ? one.name : "No name";
  const HOW: Record<TenderMethod, "cash" | "credit" | "mobile" | "transfers"> =
    {
      CASH: "cash",
      CREDIT: "credit",
      EXTERNAL: "transfers",
      QR: "mobile",
      USSD: "mobile",
    };

  const moves: { at: Date; row: Cell[] }[] = [];
  for (const sale of sales) {
    const sum = month(sale.businessDate);
    sum.sales += 1;
    sum.sold += sale.total;
    for (const tender of sale.tenders) {
      sum[HOW[tender.method]] += tender.amount;
      if (tender.method === "CREDIT") continue;
      moves.push({
        at: sale.occurredAt,
        row: [
          sale.occurredAt,
          `Sale ${sale.number}`,
          who(sale.customer),
          methodWord(tender.method),
          tender.reference,
          proof(tender.evidenceClass),
          money(tender.amount),
        ],
      });
    }
  }
  for (const entry of repaid) {
    month(entry.occurredAt).paidBack -= entry.amount;
    moves.push({
      at: entry.occurredAt,
      row: [
        entry.occurredAt,
        "Credit paid back",
        who(entry.customer),
        entry.evidenceClass === "PROVIDER_VERIFIED"
          ? "Mobile money"
          : "Paid to the shop",
        entry.note,
        proof(entry.evidenceClass),
        money(-entry.amount),
      ],
    });
  }
  for (const refund of refunds) {
    const { createdAt, sale } = refund.return;
    month(createdAt).givenBack += refund.amount;
    moves.push({
      at: createdAt,
      row: [
        createdAt,
        `Given back on ${sale.number}`,
        who(sale.customer),
        refund.method === "CASH" ? "Cash" : "Mobile money sent",
        null,
        proof(refund.evidenceClass),
        money(-refund.amount),
      ],
    });
  }
  moves.sort((a, b) => a.at.getTime() - b.at.getTime());

  const line = (label: string, m: Month): Cell[] => [
    label,
    m.sales,
    money(m.sold),
    money(m.cash),
    money(m.mobile),
    money(m.transfers),
    money(m.credit),
    money(m.paidBack),
    money(m.givenBack),
    money(m.cash + m.mobile + m.transfers + m.paidBack - m.givenBack),
  ];
  const byMonth = [...months].sort(([a], [b]) => a.localeCompare(b));
  const total = byMonth.reduce<Month>(
    (sum, [, m]) => ({
      cash: sum.cash + m.cash,
      credit: sum.credit + m.credit,
      givenBack: sum.givenBack + m.givenBack,
      mobile: sum.mobile + m.mobile,
      paidBack: sum.paidBack + m.paidBack,
      sales: sum.sales + m.sales,
      sold: sum.sold + m.sold,
      transfers: sum.transfers + m.transfers,
    }),
    {
      cash: 0n,
      credit: 0n,
      givenBack: 0n,
      mobile: 0n,
      paidBack: 0n,
      sales: 0,
      sold: 0n,
      transfers: 0n,
    },
  );

  return [
    {
      head: [
        "Month",
        "Sales",
        "Sold (GHS)",
        "Cash (GHS)",
        "Mobile money, confirmed (GHS)",
        "Transfers (GHS)",
        "Sold on credit (GHS)",
        "Credit paid back (GHS)",
        "Given back (GHS)",
        "Money received (GHS)",
      ],
      name: "Summary",
      rows: [...byMonth.map(([key, m]) => line(key, m)), line("Total", total)],
      widths: [12, 9, 15, 15, 30, 16, 21, 23, 17, 21],
    },
    {
      head: [
        "Date",
        "Sale",
        "What was sold",
        "Branch",
        "Sold by",
        "Customer",
        "Paid by",
        "Tax (GHS)",
        "Total (GHS)",
      ],
      name: "Sales",
      rows: sales.map((sale) => [
        sale.occurredAt,
        sale.number,
        sale.lines.map((one) => item(one.nameSnapshot)).join("; ") ||
          (sale.note ?? "Not recorded"),
        sale.branch.name,
        sale.seller
          ? (sale.seller.name ?? localPhone(sale.seller.person.phone))
          : "Paid by the customer's own scan",
        who(sale.customer),
        [...new Set(sale.tenders.map((one) => methodWord(one.method)))].join(
          ", ",
        ),
        money(sale.tax),
        money(sale.total),
      ]),
      widths: [19, 14, 46, 16, 20, 20, 22, 11, 13],
    },
    {
      head: [
        "Date",
        "Sale",
        "Item",
        "How many",
        "Price (GHS)",
        "Discount (GHS)",
        "Total (GHS)",
      ],
      name: "Items sold",
      rows: sales.flatMap((sale) =>
        sale.lines.map((one) => [
          sale.occurredAt,
          sale.number,
          item(one.nameSnapshot),
          Number(Quantity.format(Quantity.of(one.count))),
          money(one.unitPrice),
          money(one.discount),
          money(one.lineTotal),
        ]),
      ),
      widths: [19, 14, 40, 11, 13, 15, 13],
    },
    {
      head: [
        "Date",
        "What for",
        "Customer",
        "How",
        "Reference",
        "Whose word",
        "Amount (GHS)",
      ],
      name: "Money received",
      rows: moves.map((move) => move.row),
      widths: [19, 28, 20, 22, 24, 27, 15],
    },
  ];
}

/** What a link carries, signed. */
const zLink = z.strictObject({ businessId: zId, period: zHistoryPeriod });

/** Where a sales history is downloaded: a link good for ten minutes, on record. */
export async function historyLink(
  session: Session,
  businessId: string,
  period: Period,
): Promise<{ path: string }> {
  await withActor(
    session,
    businessId,
    "report.view_financial",
    async (tx, actor) => {
      branchesOf(actor, period.branchId);
      await writeAudit(tx, {
        action: "report.exported",
        actor: { id: actor.personId, type: "PERSON" },
        after: { ...period, format: "XLSX", report: "history" },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
      });
    },
  );
  const token = await signAccessToken(
    AUDIENCES.HISTORY,
    // The days and the branch are part of what is signed, so the link gives
    // what was put on record and nothing wider.
    {
      sessionId: JSON.stringify({ businessId, period }),
      subject: session.personId,
    },
    LINK_SECONDS,
  );
  return { path: `/sales-history/${token}` };
}

/** The file behind a link, while the person who asked may still see it. */
export async function historyFile(
  token: string,
): Promise<{ file: Buffer; period: Period }> {
  const claims = await verifyAccessToken(AUDIENCES.HISTORY, token);
  if (!claims) throw new AppError("NOT_FOUND", "the link has ended");
  const { businessId, period } = zLink.parse(JSON.parse(claims.sessionId));
  if (!(await claim(`history:${businessId}`, 10, 600)))
    throw new AppError("RATE_LIMITED", "sales histories of one business");
  const made = await withActor(
    { personId: claims.subject, via: "APP" },
    businessId,
    "report.view_financial",
    (tx, actor) => sheets(tx, branchesOf(actor, period.branchId), period),
    TIMEOUT_MS,
  );
  return { file: workbook(made), period };
}
