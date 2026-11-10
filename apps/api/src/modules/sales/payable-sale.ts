import type { SaleStatus } from "../../../generated/prisma/client";
import { opsDb, type Tx } from "../../platform/db";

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
  expiresAt: Date | null;
  number: string;
  saleId: string;
  status: SaleStatus;
  /** The sale's one digital tender. */
  tender: { amount: bigint; id: string };
}

export async function payableSale(
  tx: Tx,
  saleId: string,
): Promise<PayableSale | null> {
  const sale = await tx.sale.findFirst({
    select: {
      branch: { select: { business: { select: { name: true } } } },
      expiresAt: true,
      number: true,
      status: true,
      tenders: {
        select: { amount: true, id: true },
        where: { method: { in: ["QR", "USSD"] } },
      },
    },
    where: { id: saleId },
  });
  const tender = sale?.tenders[0];
  if (!sale || !tender) return null;
  return {
    business: sale.branch.business.name,
    expiresAt: sale.expiresAt,
    number: sale.number,
    saleId,
    status: sale.status,
    tender,
  };
}
