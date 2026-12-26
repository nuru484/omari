import type { SaleStatus } from "../../../generated/prisma/client";
import { opsDb, type Tx } from "../../platform/db";
import { pictureUrl } from "../../platform/brand";

/**
 * Finds the sale a pay token opens. The business is not known until the
 * token is read, so this one narrow lookup runs as omari_ops and returns
 * only what scopes the request (design 3.6).
 */
export async function saleByPayToken(
  payToken: string,
): Promise<{ businessId: string; saleId: string } | null> {
  const sale = await opsDb.sale.findUnique({
    select: { businessId: true, id: true },
    where: { payToken },
  });
  return sale && { businessId: sale.businessId, saleId: sale.id };
}

/** What the payments module may know of a sale that takes a digital payment. */
export interface PayableSale {
  business: string;
  logoUrl: null | string;
  expiresAt: Date | null;
  saleId: string;
  /**
   * What the cashier was handed for a sale that then was not paid: the
   * other tenders of a sale that expired or was cancelled.
   */
  giveBack: { amount: bigint; method: "CASH" | "CREDIT" | "EXTERNAL" }[];
  /** What is being bought, as the cashier rang it up. */
  lines: { count: bigint; lineTotal: bigint; name: string }[];
  number: string;
  /** The token of the sale's receipt, once it has one. */
  receiptToken: null | string;
  /** Six digits the customer can pay the sale by. */
  saleCode: null | string;
  status: SaleStatus;
  /** The sale's one digital tender. */
  tender: { amount: bigint; id: string };
  /** The whole sale, in pesewas. */
  total: bigint;
}

export async function payableSale(
  tx: Tx,
  saleId: string,
): Promise<PayableSale | null> {
  const sale = await tx.sale.findFirst({
    select: {
      branch: {
        select: { business: { select: { logoKey: true, name: true } } },
      },
      expiresAt: true,
      lines: {
        orderBy: { id: "asc" },
        select: { count: true, lineTotal: true, nameSnapshot: true },
      },
      number: true,
      receipt: { select: { token: true } },
      saleCode: true,
      status: true,
      total: true,
      tenders: {
        orderBy: { id: "asc" },
        select: { amount: true, id: true, method: true, status: true },
      },
    },
    where: { id: saleId },
  });
  const tender = sale?.tenders.find(
    (one) => one.method === "QR" || one.method === "USSD",
  );
  if (!sale || !tender) return null;
  return {
    business: sale.branch.business.name,
    logoUrl: pictureUrl(sale.branch.business.logoKey),
    expiresAt: sale.expiresAt,
    giveBack: sale.tenders.flatMap((one) =>
      one.status === "ABANDONED" &&
      (one.method === "CASH" ||
        one.method === "CREDIT" ||
        one.method === "EXTERNAL")
        ? [{ amount: one.amount, method: one.method }]
        : [],
    ),
    lines: sale.lines.map((line) => ({
      count: line.count,
      lineTotal: line.lineTotal,
      name: line.nameSnapshot,
    })),
    number: sale.number,
    receiptToken: sale.receipt?.token ?? null,
    saleCode: sale.saleCode,
    saleId,
    status: sale.status,
    tender: { amount: tender.amount, id: tender.id },
    total: sale.total,
  };
}
