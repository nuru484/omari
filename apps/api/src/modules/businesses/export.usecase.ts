import { AppError, can, localPhone, Quantity } from "@omari/core";

import {
  AUDIENCES,
  signAccessToken,
  verifyAccessToken,
} from "../../platform/auth";
import { writeAudit } from "../../platform/audit";
import { type Actor, withActor } from "../../platform/authz";
import { csvLine, plainCell } from "../../platform/csv";
import type { Tx } from "../../platform/db";
import { claim } from "../../platform/rate-limit";
import { zipOf } from "../../platform/zip";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Long enough to press Download, and no longer. */
const LINK_SECONDS = 10 * 60;
const PAGE = 5000;
const TIMEOUT_MS = 60_000;

const cedis = (pesewas: bigint | null): string =>
  pesewas === null ? "" : (Number(pesewas) / 100).toFixed(2);
const many = (thousandths: bigint): string =>
  Quantity.format(Quantity.of(thousandths));
const sheet = (
  head: readonly string[],
  rows: readonly (readonly string[])[],
): string =>
  `\uFEFF${[head, ...rows].map((row) => csvLine(row)).join("\r\n")}\r\n`;

/** Every row of a table that is read by id, a page at a time. */
async function all<T extends { id: string }>(
  read: (after: string | undefined) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = await read(rows.at(-1)?.id);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}
const from = (after: string | undefined) => ({
  orderBy: { id: "asc" as const },
  take: PAGE,
  ...(after ? { where: { id: { gt: after } } } : {}),
});

/** The business's records as spreadsheets. Row-level security keeps it to this business. */
async function sheets(tx: Tx): Promise<{ name: string; text: string }[]> {
  const branches = new Map(
    (await tx.branch.findMany({ select: { id: true, name: true } })).map(
      (branch) => [branch.id, branch.name],
    ),
  );
  const branch = (id: string) => plainCell(branches.get(id) ?? "");
  const sales = await all((after) =>
    tx.sale.findMany({
      include: {
        customer: { select: { name: true } },
        lines: true,
        seller: { select: { name: true, person: { select: { phone: true } } } },
        tenders: true,
      },
      ...from(after),
    }),
  );
  const variants = await all((after) =>
    tx.variant.findMany({
      include: {
        product: { select: { name: true } },
        stockPositions: true,
        units: true,
      },
      ...from(after),
    }),
  );
  const customers = await all((after) => tx.customer.findMany(from(after)));
  const expenses = await all((after) =>
    tx.expense.findMany({
      include: { category: { select: { name: true } } },
      ...from(after),
    }),
  );
  const named = (one: (typeof variants)[number]) =>
    plainCell(one.name ? `${one.product.name}, ${one.name}` : one.product.name);
  return [
    {
      name: "sales.csv",
      text: sheet(
        [
          "Number",
          "Date",
          "Branch",
          "Sold by",
          "Customer",
          "Status",
          "Tax GHS",
          "Total GHS",
        ],
        sales.map((sale) => [
          sale.number,
          sale.occurredAt.toISOString(),
          branch(sale.branchId),
          plainCell(
            sale.seller
              ? (sale.seller.name ?? localPhone(sale.seller.person.phone))
              : "",
          ),
          plainCell(sale.customer?.name ?? ""),
          sale.status,
          cedis(sale.tax),
          cedis(sale.total),
        ]),
      ),
    },
    {
      name: "items-sold.csv",
      text: sheet(
        ["Sale", "Item", "How many", "Price GHS", "Discount GHS", "Total GHS"],
        sales.flatMap((sale) =>
          sale.lines.map((line) => [
            sale.number,
            plainCell(line.nameSnapshot),
            many(line.count),
            cedis(line.unitPrice),
            cedis(line.discount),
            cedis(line.lineTotal),
          ]),
        ),
      ),
    },
    {
      name: "payments.csv",
      text: sheet(
        ["Sale", "Paid by", "Reference", "Status", "Amount GHS"],
        sales.flatMap((sale) =>
          sale.tenders.map((tender) => [
            sale.number,
            tender.method,
            plainCell(tender.reference ?? ""),
            tender.status,
            cedis(tender.amount),
          ]),
        ),
      ),
    },
    {
      name: "products.csv",
      text: sheet(
        ["Product", "Sold as", "Barcode", "Price GHS", "Status"],
        variants.flatMap((variant) =>
          variant.units.map((unit) => [
            named(variant),
            plainCell(unit.name),
            unit.barcode ?? "",
            cedis(unit.price),
            unit.status,
          ]),
        ),
      ),
    },
    {
      name: "stock.csv",
      text: sheet(
        ["Product", "Branch", "On hand", "Unit"],
        variants.flatMap((variant) =>
          variant.stockPositions.map((held) => [
            named(variant),
            branch(held.branchId),
            many(held.onHand),
            plainCell(variant.baseUnit),
          ]),
        ),
      ),
    },
    {
      name: "customers.csv",
      text: sheet(
        ["Name", "Phone", "Owes GHS", "Customer since"],
        customers
          .filter((customer) => customer.anonymisedAt === null)
          .map((customer) => [
            plainCell(customer.name),
            localPhone(customer.phone),
            cedis(customer.balance),
            customer.createdAt.toISOString().slice(0, 10),
          ]),
      ),
    },
    {
      name: "expenses.csv",
      text: sheet(
        ["Date", "Branch", "What for", "Note", "Amount GHS"],
        expenses.map((expense) => [
          expense.spentOn.toISOString().slice(0, 10),
          branch(expense.branchId),
          plainCell(expense.category.name),
          plainCell(expense.note ?? ""),
          cedis(expense.amount),
        ]),
      ),
    },
  ];
}

/**
 * The file holds everything, so it is for whoever may already see all of
 * it: every sale, the stock, the expenses and the customers, at every branch.
 */
function seesAll(actor: Actor): void {
  const needs = [
    "sale.view_all",
    "stock.view",
    "expense.record",
    "report.view_financial",
  ] as const;
  if (
    actor.branches !== "ALL" ||
    !needs.every((permission) => can(actor, permission))
  )
    throw new AppError("FORBIDDEN", "the records go beyond what they may see");
}

/** Files made for one business in ten minutes: each reads everything it has. */
const FILES = 5;

/**
 * Where the owner's phone downloads everything the business has recorded:
 * a link good for ten minutes, given after a fresh code (design 6.2).
 */
export async function exportLink(
  session: Session,
  businessId: string,
): Promise<{ path: string }> {
  await withActor(session, businessId, "customer.export", (tx, actor) => {
    seesAll(actor);
    return writeAudit(tx, {
      action: "business.exported",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
  });
  const token = await signAccessToken(
    AUDIENCES.EXPORT,
    { sessionId: businessId, subject: session.personId },
    LINK_SECONDS,
  );
  return { path: `/v1/exports/${token}` };
}

/** The records behind a link, while the person who asked is still the owner. */
export async function exportFile(token: string): Promise<Buffer> {
  const claims = await verifyAccessToken(AUDIENCES.EXPORT, token);
  if (!claims) throw new AppError("NOT_FOUND", "the link has ended");
  if (!(await claim(`export:${claims.sessionId}`, FILES, 600)))
    throw new AppError("RATE_LIMITED", "exports of one business");
  const files = await withActor(
    { personId: claims.subject, via: "APP" },
    claims.sessionId,
    "customer.export",
    (tx, actor) => {
      seesAll(actor);
      return sheets(tx);
    },
    TIMEOUT_MS,
  );
  return zipOf(files);
}
