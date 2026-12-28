import { newId } from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import type { Tx } from "../../platform/db";

/**
 * What is left to pay on invoices in force: all of one that is not a sale
 * yet. Of one that is, what the customer was let to pay later, less what
 * payments went to it, less what returns of its goods took off the debt.
 */
export const leftOn = (invoice: Prisma.Sql): Prisma.Sql => Prisma.sql`(CASE
  WHEN ${invoice}.sale_id IS NULL THEN ${invoice}.total
  ELSE COALESCE((SELECT sum(c.amount) FROM credit_entry c
      WHERE c.business_id = ${invoice}.business_id AND c.sale_id = ${invoice}.sale_id
        AND c.type = 'CHARGE'), 0)
  - COALESCE((SELECT sum(p.amount) FROM invoice_payment p
      WHERE p.business_id = ${invoice}.business_id AND p.invoice_id = ${invoice}.id), 0)
  + COALESCE((SELECT sum(c.amount) FROM credit_entry c
      WHERE c.business_id = ${invoice}.business_id AND c.sale_id = ${invoice}.sale_id
        AND c.type = 'RETURN'), 0)
END)::bigint`;

/**
 * Shares money that came off a customer's debt over their invoices, in the
 * transaction that wrote it: first to the one it was paid for, where it
 * names one, then to whichever is due first. What is over is for what they
 * owe without an invoice.
 */
export async function shareOverInvoices(
  tx: Tx,
  entry: {
    amount: bigint;
    businessId: string;
    customerId: string;
    entryId: string;
    invoiceId?: string | undefined;
  },
): Promise<void> {
  const { businessId, customerId, entryId, invoiceId } = entry;
  // The customer's row is already locked by the change to what they owe.
  const open = await tx.$queryRaw<{ id: string; left: bigint }[]>`
    SELECT i.id, ${leftOn(Prisma.sql`i`)} AS left
    FROM invoice i
    WHERE i.business_id = ${businessId}::uuid AND i.customer_id = ${customerId}::uuid
      AND i.kind = 'INVOICE' AND i.status = 'SENT'
      -- Nothing is owed on one that is not a sale yet.
      AND i.sale_id IS NOT NULL
    ORDER BY (i.id = ${invoiceId ?? null}::uuid) DESC NULLS LAST, i.due_on, i.id`;
  let over = entry.amount;
  const data: Prisma.InvoicePaymentCreateManyInput[] = [];
  for (const { id, left } of open) {
    if (over <= 0n) break;
    if (left <= 0n) continue;
    const amount = left < over ? left : over;
    data.push({
      amount,
      businessId,
      creditEntryId: entryId,
      id: newId(),
      invoiceId: id,
    });
    over -= amount;
  }
  if (data.length > 0) await tx.invoicePayment.createMany({ data });
}
