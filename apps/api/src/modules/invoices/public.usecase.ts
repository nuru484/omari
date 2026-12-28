import { AppError, type PublicInvoice } from "@omari/core";

import { BRAND, toBrand } from "../../platform/brand";
import { takesMobileMoney } from "../../platform/collection";
import { opsDb, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import { linkForInvoice } from "../payments";
import { refuseWhileSuspended } from "../plans";
import { createCustomerSale } from "../sales";
import { documentOf, leftOf, saleOf } from "./invoices.usecase";

/** Which business a token's invoice is of; a draft is nobody else's to see. */
async function placeOf(token: string) {
  const found = await opsDb.invoice.findUnique({
    select: { businessId: true, id: true, status: true },
    where: { token },
  });
  if (!found || found.status === "DRAFT")
    throw new AppError("NOT_FOUND", "unknown invoice");
  return found;
}

/** An invoice or a quote, for whoever holds its link. */
export async function invoiceByToken(token: string): Promise<PublicInvoice> {
  const { businessId, id } = await placeOf(token);
  return withTenant(businessId, async (tx) => {
    const row = await tx.invoice.findUniqueOrThrow({
      include: {
        branch: { select: { name: true } },
        customer: { select: { name: true, phone: true } },
        lines: { orderBy: { position: "asc" } },
      },
      where: { businessId_id: { businessId, id } },
    });
    const business = await tx.business.findUniqueOrThrow({
      select: { ...BRAND, name: true, tin: true },
      where: { id: businessId },
    });
    const left = await leftOf(tx, row);
    return {
      ...documentOf(row, left, new Date().toISOString().slice(0, 10)),
      branch: row.branch.name,
      brand: toBrand(business),
      business: business.name,
      payable:
        row.kind === "INVOICE" &&
        row.status === "SENT" &&
        left > 0n &&
        (await takesMobileMoney(tx, businessId)),
      tin: business.tin,
    };
  });
}

/** Where the customer pays what is left on their invoice, by mobile money. */
export async function payByToken(token: string): Promise<{ payPath: string }> {
  const { businessId, id } = await placeOf(token);
  // The same waits as any sale paid from a customer's own phone.
  const [waitMinutes, capMinutes] = [
    await setting("sale.digital_expiry_minutes"),
    await setting("sale.digital_hard_cap_minutes"),
  ];
  return withTenant(businessId, async (tx) => {
    // Two presses at once open one payment.
    await tx.$queryRaw`
      SELECT 1 FROM invoice
      WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await tx.invoice.findUniqueOrThrow({
      include: { lines: { orderBy: { position: "asc" } } },
      where: { businessId_id: { businessId, id } },
    });
    const left = await leftOf(tx, row);
    if (row.kind !== "INVOICE" || row.status !== "SENT" || left <= 0n)
      throw new AppError("CONFLICT", "nothing is left to pay on it");
    if (!(await takesMobileMoney(tx, businessId)))
      throw new AppError("NO_ACTIVE_SETTLEMENT_ACCOUNT", `shop ${businessId}`);
    if (!row.saleId) {
      const waiting =
        row.paySaleId &&
        (await tx.sale.findFirst({
          select: { payToken: true },
          where: {
            businessId,
            expiresAt: { gt: new Date() },
            id: row.paySaleId,
            status: "AWAITING_PAYMENT",
          },
        }));
      if (waiting && waiting.payToken)
        return { payPath: `/pay/${waiting.payToken}` };
      await refuseWhileSuspended(tx, businessId);
      const basket = await saleOf(tx, row);
      const made = await createCustomerSale(tx, {
        amount: basket.total,
        basket,
        branchId: row.branchId,
        businessId,
        capMinutes,
        customerId: row.customerId,
        waitMinutes,
      });
      await tx.invoice.update({
        data: { paySaleId: made.saleId },
        where: { businessId_id: { businessId, id } },
      });
      return { payPath: `/pay/${made.payToken}` };
    }
    // One that is a sale already: what is left is the customer's credit.
    const payToken = await linkForInvoice(tx, {
      businessId,
      createdBy: row.createdBy,
      customerId: row.customerId,
      invoiceId: id,
      left,
    });
    return { payPath: `/pay/${payToken}` };
  });
}
