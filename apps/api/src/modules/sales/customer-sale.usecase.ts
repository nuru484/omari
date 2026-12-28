import { AppError, lineAmounts, newId, newToken } from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { randomInt } from "node:crypto";

import type { Tx } from "../../platform/db";

import { writeAudit } from "../../platform/audit";
import { businessDate } from "./domain/business-date";
import { writeLines } from "./create-digital-sale.usecase";
import { variantsOf } from "./record-sale.usecase";
import { amountTax, saleTax } from "./tax";
import type { Priced } from "./web-sale.usecase";

/**
 * Creates the sale behind a payment a customer starts themselves, from a
 * shop's own QR (design 7.9, 7.13), made by no phone and no member of
 * staff, waiting to be paid. One that is only an amount is seen once it is
 * paid, under Needs details, where staff say what it was for. One with the
 * goods picked needs nothing more said: they leave stock when it is paid,
 * even where the book was short, since the customer is holding them.
 *
 * Its number is Q and six digits, drawn until one is free: no phone's
 * counter issues these.
 */
export async function createCustomerSale(
  tx: Tx,
  input: {
    amount: bigint;
    /** The goods picked, priced; the amount is what they come to. */
    basket?: Priced | undefined;
    branchId: string;
    businessId: string;
    capMinutes: number;
    /** Who is paying, where the shop asked them by name. */
    customerId?: string;
    waitMinutes: number;
  },
  now: Date = new Date(),
): Promise<{ payToken: string; saleId: string }> {
  const { amount, basket, branchId, businessId } = input;
  if (amount <= 0n) throw new AppError("AMOUNT_MISMATCH", "nothing to pay");
  let number = "";
  for (let tries = 0; tries < 8 && number === ""; tries++) {
    const drawn = `Q-${String(randomInt(1_000_000)).padStart(6, "0")}`;
    const taken = await tx.sale.count({ where: { businessId, number: drawn } });
    if (taken === 0) number = drawn;
  }
  if (number === "") throw new AppError("CONFLICT", "no free sale number");
  const saleId = newId();
  const payToken = newToken();
  // Nobody at a counter priced this: where the business charges tax, it is
  // inside what the customer typed.
  const lines = basket
    ? await saleTax(tx, businessId, now, basket, Prisma.DbNull)
    : null;
  const tax =
    lines?.sale ??
    (await amountTax(tx, businessId, amount, now, Prisma.DbNull));
  await tx.sale.create({
    data: {
      branchId,
      businessDate: businessDate(now),
      businessId,
      customerId: input.customerId ?? null,
      expiresAt: new Date(now.getTime() + input.waitMinutes * 60_000),
      hardExpiresAt: new Date(
        now.getTime() + Math.max(input.waitMinutes, input.capMinutes) * 60_000,
      ),
      id: saleId,
      kind: basket ? "BASKET" : "AMOUNT_ONLY",
      number,
      occurredAt: now,
      payToken,
      source: "CUSTOMER_INITIATED",
      status: "AWAITING_PAYMENT",
      tax: tax.tax,
      taxInclusive: lines?.inclusive ?? true,
      taxParts: tax.parts,
      total: amount,
    },
  });
  if (basket && lines)
    await writeLines(
      tx,
      { branchId, businessId, saleId },
      {
        known: await variantsOf(tx, businessId, saleId, basket.lines),
        lines: basket.lines.map((line) => ({
          ...line,
          amounts: lineAmounts(line),
        })),
        tax: lines.lines,
      },
      true,
    );
  // Only a provider can confirm this tender (INV-9).
  await tx.saleTender.create({
    data: {
      amount,
      businessId,
      evidenceClass: "PROVIDER_VERIFIED",
      id: newId(),
      method: "QR",
      saleId,
      status: "PENDING",
    },
  });
  await writeAudit(tx, {
    action: "sale.created",
    actor: { id: null, type: "SYSTEM" },
    after: { number, source: "CUSTOMER_INITIATED", total: amount.toString() },
    realm: "SYSTEM",
    resource: { id: saleId, type: "sale" },
  });
  return { payToken, saleId };
}
