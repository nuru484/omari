import {
  AppError,
  can,
  type DaySummary,
  localPhone,
  maskWallet,
  type SaleReceiptView,
  type SaleRow,
  type SaleTaxView,
  type SaleView,
  TENDER_METHODS,
  type TenderMethod,
  zTaxPartWire,
} from "@omari/core";
import { z } from "zod";

import type { Prisma } from "../../../generated/prisma/client";

import type { DeviceContext } from "../devices";

import { type Actor, authorize, withActor } from "../../platform/authz";
import { pageSize } from "../../platform/page-size";
import { BRAND, toBrand } from "../../platform/brand";
import { opsDb, type Tx, withTenant } from "../../platform/db";
import { businessDate } from "./domain/business-date";
import { refundRoom, returnsOf } from "./return-sale.usecase";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

// Its lines and returns are read and counted here, never by Prisma's `_count`:
// that adds up every line the business ever sold to count one page's.
const ROW = {
  branchId: true,
  customer: { select: { name: true } },
  flags: true,
  id: true,
  kind: true,
  lines: {
    orderBy: { id: "asc" },
    select: { nameSnapshot: true },
  },
  note: true,
  number: true,
  occurredAt: true,
  returns: { select: { id: true } },
  seller: { select: { name: true, person: { select: { phone: true } } } },
  source: true,
  status: true,
  tenders: { orderBy: { id: "asc" }, select: { method: true } },
  total: true,
} satisfies Prisma.SaleSelect;

type Kept = Prisma.SaleGetPayload<{ select: typeof ROW }>;

/** Paid is one fact and paid out another (design 7.15). */
const PAYOUT_STATE = {
  MISMATCH: "CHECKING",
  SETTLED: "PAID_OUT",
  UNSETTLED: "PENDING",
} as const;

const toRow = (sale: Kept): SaleRow => ({
  branchId: sale.branchId,
  byCustomer: sale.source === "CUSTOMER_INITIATED",
  customer: sale.customer?.name ?? null,
  flags: sale.flags,
  id: sale.id,
  items: sale.lines[0]
    ? { first: sale.lines[0].nameSnapshot, more: sale.lines.length - 1 }
    : // A quick sale has no items, only what the seller typed it was for.
      sale.note
      ? { first: sale.note, more: 0 }
      : null,
  kind: sale.kind,
  methods: [...new Set(sale.tenders.map((tender) => tender.method))],
  needsDetails:
    sale.kind === "AMOUNT_ONLY" &&
    sale.status === "COMPLETED" &&
    sale.lines.length === 0 &&
    sale.returns.length === 0,
  number: sale.number,
  occurredAt: sale.occurredAt.toISOString(),
  seller: sale.seller
    ? (sale.seller.name ?? localPhone(sale.seller.person.phone))
    : null,
  status: sale.status,
  total: sale.total.toString(),
});

/**
 * Which sales a member reads: a manager all of them, a seller their own,
 * and anyone of some branches only those branches' (design Appendix A).
 */
function within(actor: Actor, branchId: string | undefined) {
  const { businessId } = actor;
  if (branchId) authorize(actor, "sale.view_own", { branchId, businessId });
  return {
    businessId,
    ...(branchId
      ? { branchId }
      : actor.branches === "ALL"
        ? {}
        : { branchId: { in: [...actor.branches] } }),
    // Under AND, so a filter beside it can add conditions of its own
    // without replacing these.
    AND: [
      // One a customer started is shown to staff only once it is paid (7.9).
      {
        OR: [{ source: "STAFF" as const }, { status: "COMPLETED" as const }],
      },
      // A seller reads their own sales, and those customers started
      // themselves, which are nobody's until someone says what they were for.
      ...(can(actor, "sale.view_all")
        ? []
        : [
            {
              OR: [
                { createdBy: actor.membershipId },
                { source: "CUSTOMER_INITIATED" as const },
              ],
            },
          ]),
    ],
  };
}

const dayOf = (date: string | undefined): Date =>
  date ? new Date(`${date}T00:00:00.000Z`) : businessDate(new Date());

/** Sales, newest first, 50 at a time: by branch, by day, or only those to look at. */
export const listSales = (
  session: Session,
  businessId: string,
  filter: {
    after?: string;
    branchId?: string;
    date?: string;
    flagged?: "1";
    method?: TenderMethod;
    needsDetails?: "1";
  },
): Promise<{ next: null | string; sales: SaleRow[] }> =>
  withActor(session, businessId, "sale.view_own", async (tx, actor) => {
    const rows = await tx.sale.findMany({
      orderBy: { id: "desc" },
      select: ROW,
      take: pageSize() + 1,
      where: {
        ...within(actor, filter.branchId),
        ...(filter.date ? { businessDate: dayOf(filter.date) } : {}),
        ...(filter.flagged ? { NOT: { flags: { isEmpty: true } } } : {}),
        ...(filter.method
          ? { tenders: { some: { method: filter.method } } }
          : {}),
        ...(filter.needsDetails
          ? {
              kind: "AMOUNT_ONLY" as const,
              lines: { none: {} },
              returns: { none: {} },
              status: "COMPLETED" as const,
            }
          : {}),
        ...(filter.after ? { id: { lt: filter.after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      sales: page.map(toRow),
    };
  });

/** The tax a sale carried, by rule; null when it carried none. */
const taxView = (sale: {
  tax: bigint;
  taxInclusive: boolean;
  taxParts: Prisma.JsonValue;
}): null | SaleTaxView =>
  sale.tax === 0n
    ? null
    : {
        inclusive: sale.taxInclusive,
        parts: z
          .array(zTaxPartWire)
          .parse(sale.taxParts)
          .map(({ amount, name, rateBp }) => ({ amount, name, rateBp })),
        total: sale.tax.toString(),
      };

/** One sale, whole, as found by `where`. What it cost is included only when asked. */
async function saleWhole(
  tx: Tx,
  where: Prisma.SaleWhereInput & { businessId: string },
  costs: boolean,
): Promise<SaleView> {
  const sale = await tx.sale.findFirst({
    select: {
      ...ROW,
      details: {
        select: {
          attacher: {
            select: { name: true, person: { select: { phone: true } } },
          },
          createdAt: true,
        },
      },
      lines: {
        include: {
          returned: { select: { count: true } },
          variant: { select: { product: { select: { kind: true } } } },
        },
        orderBy: { id: "asc" },
      },
      note: true,
      receipt: { select: { sms: true, token: true } },
      tax: true,
      taxInclusive: true,
      taxParts: true,
      tenders: { orderBy: { id: "asc" } },
    },
    where,
  });
  if (!sale) throw new AppError("NOT_FOUND", "no such sale");
  const room = await refundRoom(tx, where.businessId, sale);
  // Read here and not through the payments module, which depends on this
  // one: whether the sale's confirmed payment has been paid out yet.
  const paid = await tx.paymentAttempt.findFirst({
    orderBy: { confirmedAt: "desc" },
    select: { settledAt: true, settlementStatus: true },
    where: {
      businessId: where.businessId,
      status: "SUCCEEDED",
      tender: { saleId: sale.id },
    },
  });
  const payout = paid && {
    at: paid.settledAt?.toISOString() ?? null,
    state: PAYOUT_STATE[paid.settlementStatus],
  };
  return {
    ...toRow(sale),
    details: sale.details
      ? {
          at: sale.details.createdAt.toISOString(),
          by:
            sale.details.attacher.name ??
            localPhone(sale.details.attacher.person.phone),
        }
      : null,
    lines: sale.lines.map((line) => ({
      count: line.count.toString(),
      discount: line.discount.toString(),
      id: line.id,
      lineTotal: line.lineTotal.toString(),
      ...(line.variant.product.kind === "RECIPE"
        ? { made: true as const }
        : {}),
      name: line.nameSnapshot,
      returned: line.returned
        .reduce((sum, part) => sum + part.count, 0n)
        .toString(),
      unitPrice: line.unitPrice.toString(),
      ...(costs ? { costSnapshot: line.costSnapshot?.toString() ?? null } : {}),
    })),
    note: sale.note,
    receiptPath: sale.receipt ? `/r/${sale.receipt.token}` : null,
    receiptSms: sale.receipt?.sms ?? null,
    refundRoom: {
      credit: room.credit.toString(),
      paid: room.paid.toString(),
    },
    returns: await returnsOf(tx, where.businessId, sale.id),
    tax: taxView(sale),
    tenders: sale.tenders.map((tender) => {
      const verified =
        tender.evidenceClass === "PROVIDER_VERIFIED" &&
        tender.status === "CONFIRMED";
      return {
        amount: tender.amount.toString(),
        id: tender.id,
        method: tender.method,
        payout: verified ? payout : null,
        reference: tender.reference,
        status: tender.status,
        verified,
      };
    }),
  };
}

/** One sale, whole. What it cost goes only to who may see cost. */
export const getSale = (
  session: Session,
  businessId: string,
  saleId: string,
): Promise<SaleView> =>
  withActor(session, businessId, "sale.view_own", (tx, actor) =>
    saleWhole(
      tx,
      { ...within(actor, undefined), id: saleId },
      can(actor, "cost.view"),
    ),
  );

/**
 * A sale of the phone's own branch, for the counter: whoever is there
 * takes a return, whoever made the sale. Never with cost.
 */
export const saleAtCounter = (
  device: DeviceContext,
  saleId: string,
): Promise<SaleView> =>
  withTenant(device.businessId, (tx) =>
    saleWhole(
      tx,
      { branchId: device.branchId, businessId: device.businessId, id: saleId },
      false,
    ),
  );

/**
 * What customers paid at this phone's branch from the shop's own QR and
 * nobody has yet said what for (S7): newest first, the last fifty. These
 * sales were made by no phone, so no phone has them until it asks.
 */
export const unexplainedAtCounter = (
  device: DeviceContext,
): Promise<SaleRow[]> =>
  withTenant(device.businessId, async (tx) =>
    (
      await tx.sale.findMany({
        orderBy: { id: "desc" },
        select: ROW,
        take: 50,
        where: {
          branchId: device.branchId,
          businessId: device.businessId,
          kind: "AMOUNT_ONLY",
          lines: { none: {} },
          returns: { none: {} },
          source: "CUSTOMER_INITIATED",
          status: "COMPLETED",
        },
      })
    ).map(toRow),
  );

/**
 * A day's completed sales at a glance: how many, how much, how it was
 * paid, what was taken off, and how many a person should look at. A day is
 * a day in Ghana. A seller sees their own day.
 */
export const daySummary = (
  session: Session,
  businessId: string,
  filter: { branchId?: string; date?: string },
): Promise<DaySummary> =>
  withActor(session, businessId, "sale.view_own", async (tx, actor) => {
    const day = dayOf(filter.date);
    const where = {
      ...within(actor, filter.branchId),
      businessDate: day,
      status: "COMPLETED" as const,
    };
    const nextDay = new Date(day.getTime() + 24 * 60 * 60_000);
    const [sales, flagged, tenders, discount, returned] = [
      await tx.sale.aggregate({ _count: true, _sum: { total: true }, where }),
      await tx.sale.count({
        where: { ...where, NOT: { flags: { isEmpty: true } } },
      }),
      await tx.saleTender.groupBy({
        _count: true,
        _sum: { amount: true },
        by: ["method"],
        orderBy: { method: "asc" },
        where: { businessId, sale: where, status: "CONFIRMED" },
      }),
      await tx.saleLine.aggregate({
        _sum: { discount: true },
        where: { businessId, sale: where },
      }),
      // Returns count on the day they were made, whenever the sale was.
      await tx.saleReturn.aggregate({
        _count: true,
        _sum: { total: true },
        where: {
          businessId,
          createdAt: { gte: day, lt: nextDay },
          sale: within(actor, filter.branchId),
        },
      }),
    ];
    return {
      byMethod: TENDER_METHODS.flatMap((method) => {
        const paid = tenders.find((group) => group.method === method);
        return paid
          ? [
              {
                amount: (paid._sum.amount ?? 0n).toString(),
                method,
                sales: paid._count,
              },
            ]
          : [];
      }),
      date: day.toISOString().slice(0, 10),
      discount: (discount._sum.discount ?? 0n).toString(),
      flagged,
      returned: {
        amount: (returned._sum.total ?? 0n).toString(),
        returns: returned._count,
      },
      sales: sales._count,
      total: (sales._sum.total ?? 0n).toString(),
    };
  });

/**
 * The receipt a token opens, or not found: a guess learns nothing. It
 * shows the sale and how it was paid, and nothing of who bought it.
 */
export async function receiptByToken(token: string): Promise<SaleReceiptView> {
  const receipt = await opsDb.receipt.findUnique({
    select: { businessId: true, saleId: true },
    where: { token },
  });
  if (!receipt) throw new AppError("NOT_FOUND", "unknown receipt");
  return withTenant(receipt.businessId, async (tx) => {
    const sale = await tx.sale.findFirstOrThrow({
      select: {
        branch: { select: { name: true } },
        customer: { select: { anonymisedAt: true, phone: true } },
        lines: { orderBy: { id: "asc" } },
        number: true,
        occurredAt: true,
        tax: true,
        taxInclusive: true,
        taxParts: true,
        tenders: { orderBy: { id: "asc" } },
        total: true,
      },
      where: { id: receipt.saleId },
    });
    const business = await tx.business.findFirstOrThrow({
      select: {
        ...BRAND,
        name: true,
        settings: { select: { receiptFooter: true } },
        tin: true,
      },
    });
    const tax = taxView(sale);
    return {
      branch: sale.branch.name,
      brand: toBrand(business),
      business: business.name,
      footer: business.settings?.receiptFooter ?? null,
      lines: sale.lines.map((line) => ({
        count: line.count.toString(),
        lineTotal: line.lineTotal.toString(),
        name: line.nameSnapshot,
      })),
      number: sale.number,
      occurredAt: sale.occurredAt.toISOString(),
      // A customer who asked to be forgotten has no number to show.
      phone:
        sale.customer && !sale.customer.anonymisedAt
          ? maskWallet(sale.customer.phone)
          : null,
      tax,
      // A receipt that shows tax names who charged it.
      tin: tax ? business.tin : null,
      tenders: sale.tenders
        .filter((tender) => tender.status !== "ABANDONED")
        .map((tender) => ({
          amount: tender.amount.toString(),
          method: tender.method,
          verified:
            tender.evidenceClass === "PROVIDER_VERIFIED" &&
            tender.status === "CONFIRMED",
        })),
      total: sale.total.toString(),
    };
  });
}
