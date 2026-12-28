import {
  AppError,
  can,
  checkDigitalSale,
  type DigitalSaleRecord,
  discountNeedsApproval,
  evidenceOf,
  isDigital,
  lineAmounts,
  newToken,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { randomInt } from "node:crypto";

import { takesMobileMoney } from "../../platform/collection";
import { writeAudit } from "../../platform/audit";
import { isUniqueViolation, type Tx, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import { resolveCustomer } from "../customers";
import { refuseWhileSuspended } from "../plans";
import { holdStock, recipeInForce, wouldSellExpired } from "../stock";
import { businessDate } from "./domain/business-date";
import { approved, variantsOf } from "./record-sale.usecase";
import { type SellingPlace, sellerOf } from "./seller";
import { type KeptTax, saleTax } from "./tax";

export interface CreatedDigitalSale {
  expiresAt: string;
  /** What the QR carries. */
  payToken: string;
  /** Six digits the customer can pay the sale by. */
  saleCode: null | string;
  saleId: string;
}

/**
 * Writes the lines of a sale that waits to be paid, holding the stock of
 * those that are counted, in one order like everything that touches stock.
 */
export async function writeLines(
  tx: Tx,
  place: { branchId: string; businessId: string; saleId: string },
  sold: {
    known: Awaited<ReturnType<typeof variantsOf>>;
    lines: readonly (DigitalSaleRecord["lines"][number] & {
      amounts: ReturnType<typeof lineAmounts>;
    })[];
    tax: ReadonlyMap<string, KeptTax>;
  },
  allowShort: boolean,
): Promise<void> {
  const { branchId, businessId, saleId } = place;
  const { known, lines, tax } = sold;
  const costs = new Map<string, bigint | null>();
  const counted = lines
    .filter((line) => known.get(line.variantId)?.product.kind === "STOCKED")
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const line of counted) {
    const held = await holdStock(
      tx,
      {
        branchId,
        businessId,
        quantity: line.amounts.baseQuantity,
        saleId,
        saleLineId: line.id,
        variantId: line.variantId,
      },
      allowShort,
    );
    costs.set(line.id, held.averageCost);
  }
  // A made-to-order item holds no stock and takes no hold (design 7.7).
  // Its line is written under the recipe in force now, and its
  // ingredients leave when the payment is confirmed.
  const recipes = new Map<string, string>();
  for (const line of lines) {
    if (known.get(line.variantId)?.product.kind !== "RECIPE") continue;
    const recipe = await recipeInForce(tx, {
      branchId,
      businessId,
      variantId: line.variantId,
    });
    if (!recipe) continue;
    costs.set(line.id, recipe.cost);
    recipes.set(line.id, recipe.versionId);
  }
  await tx.saleLine.createMany({
    data: lines.map((line) => ({
      businessId,
      costSnapshot: costs.get(line.id) ?? null,
      count: line.count,
      discount: line.discount,
      factor: line.factor,
      id: line.id,
      lineTotal: line.lineTotal,
      nameSnapshot: line.name,
      quantity: line.amounts.baseQuantity,
      recipeVersionId: recipes.get(line.id) ?? null,
      saleId,
      sellingUnitId: line.unitId,
      tax: tax.get(line.id)?.tax ?? 0n,
      taxAdded: tax.get(line.id)?.added ?? 0n,
      taxParts: tax.get(line.id)?.parts ?? Prisma.DbNull,
      unitPrice: line.unitPrice,
      variantId: line.variantId,
    })),
  });
}

/**
 * Creates a sale that waits for the customer to pay by mobile money (design
 * 7.9). It is the same record as any sale, with one digital tender. Nothing
 * leaves stock and nothing counts as revenue until a provider confirms the
 * payment; until then:
 *
 * - each counted line's stock is held, so another digital sale cannot
 *   promise the same goods. A line that asks for more than is free is
 *   refused (S15), unless the business lets a seller sell anyway;
 * - any other tender on the sale, cash in hand or credit, is recorded as
 *   pending: it stands only once the payment is confirmed, and is given
 *   back if the sale expires or is cancelled;
 * - the sale gets a pay token for its QR and a six-digit code, and waits
 *   15 minutes for the customer to start, 30 at most.
 *
 * The phone made the sale's id, so a retry gets the same sale back.
 *
 * Each line keeps what a unit costs on average now, when it is held,
 * rather than at the moment of payment a few minutes later: a completed
 * sale's lines are never written again (INV-3).
 */
export async function createDigitalSale(
  device: SellingPlace,
  record: DigitalSaleRecord,
  now: Date = new Date(),
  again = false,
): Promise<CreatedDigitalSale> {
  const { branchId, businessId, deviceId } = device;
  const mismatch = checkDigitalSale(record);
  if (mismatch) throw new AppError(mismatch, `sale ${record.saleId}`);
  // Mobile money paused across Omari: no sale is made, and no stock held,
  // for a payment that cannot start. Read here and not through the payments
  // module, which depends on this one.
  if ((await setting("pay.provider_paused")) === 1)
    throw new AppError("PROVIDER_UNAVAILABLE", "paused by Omari");
  const [wait, cap] = [
    await setting("sale.digital_expiry_minutes"),
    await setting("sale.digital_hard_cap_minutes"),
  ];

  try {
    return await withTenant(businessId, async (tx) => {
      const existing = await tx.sale.findFirst({
        select: {
          deviceId: true,
          expiresAt: true,
          payToken: true,
          saleCode: true,
        },
        where: { id: record.saleId },
      });
      if (existing) {
        if (
          existing.deviceId !== deviceId ||
          !existing.payToken ||
          !existing.expiresAt
        )
          throw new AppError("CONFLICT", `sale ${record.saleId} exists`);
        return {
          expiresAt: existing.expiresAt.toISOString(),
          payToken: existing.payToken,
          saleCode: existing.saleCode,
          saleId: record.saleId,
        };
      }

      // A subscription suspended for want of paying takes no mobile money;
      // cash still works.
      await refuseWhileSuspended(tx, businessId);
      // Nowhere for the money to go, no digital sale (design 7.12). Cash
      // still works.
      if (!(await takesMobileMoney(tx, businessId)))
        throw new AppError(
          "NO_ACTIVE_SETTLEMENT_ACCOUNT",
          `sale ${record.saleId}`,
        );

      const known = await variantsOf(
        tx,
        businessId,
        record.saleId,
        record.lines,
      );
      const seller = await sellerOf(
        tx,
        device,
        record.staffId,
        "sale.collect_digital",
      );
      const customerId = record.customerId
        ? await resolveCustomer(tx, businessId, record.customerId)
        : null;
      if (record.customerId && !customerId)
        throw new AppError("NOT_FOUND", `the customer of ${record.saleId}`);

      const settings = await tx.businessSettings.findUnique({
        select: { discountLimitBp: true, oversellDigital: true },
        where: { businessId },
      });
      const lines = record.lines.map((line) => ({
        ...line,
        amounts: lineAmounts(line),
      }));
      if (
        record.tenders.some((tender) => tender.method === "CREDIT") &&
        !can(seller, "credit.give")
      )
        throw new AppError("FORBIDDEN", "may not sell on credit");
      const flags = new Set<string>();
      const over = lines.some((line) =>
        discountNeedsApproval(
          seller,
          line.amounts.gross,
          line.discount,
          settings?.discountLimitBp ?? 500,
        ),
      );
      // Online, someone who cannot approve an override may not sell stock
      // past its date alone (design 7.6): a manager's PIN lets it through.
      let stale = false;
      if (!can(seller, "sale.approve_override"))
        for (const line of lines) {
          if (known.get(line.variantId)?.product.kind !== "STOCKED") continue;
          stale ||= await wouldSellExpired(
            tx,
            { branchId, businessId, variantId: line.variantId },
            line.amounts.baseQuantity,
            now,
          );
        }
      // One approval covers the sale, whatever it was needed for.
      const cleared =
        (over || stale) &&
        (await approved(tx, businessId, record, seller.membershipId, now));
      if (stale && !cleared)
        throw new AppError("EXPIRED_STOCK", `sale ${record.saleId}`);
      if (over && !cleared) flags.add("DISCOUNT_UNAPPROVED");
      // The tax as the phone charged it is kept; charged by rules that are
      // not the ones in force, the sale says so.
      const tax = await saleTax(tx, businessId, now, record, Prisma.DbNull);
      if (tax.differs) flags.add("TAX_DIFFERS");

      // The sale first, then its holds, which point at it. Positions are
      // taken in one order, like everything that touches stock.
      const payToken = newToken();
      const saleCode = String(randomInt(1_000_000)).padStart(6, "0");
      const expiresAt = new Date(now.getTime() + wait * 60_000);
      await tx.sale.create({
        data: {
          branchId,
          businessDate: businessDate(now),
          businessId,
          createdBy: seller.membershipId,
          customerId,
          deviceId,
          expiresAt,
          flags: [...flags].sort(),
          hardExpiresAt: new Date(now.getTime() + Math.max(wait, cap) * 60_000),
          id: record.saleId,
          kind: record.kind,
          note: record.note,
          number: record.number,
          occurredAt: now,
          overrideId: record.overrideId,
          payToken,
          saleCode,
          status: "AWAITING_PAYMENT",
          tax: tax.sale.tax,
          taxInclusive: tax.inclusive,
          taxParts: tax.sale.parts,
          total: record.total,
        },
      });
      const allowShort =
        (settings?.oversellDigital ?? false) && record.sellAnyway;
      await writeLines(
        tx,
        { branchId, businessId, saleId: record.saleId },
        { known, lines, tax: tax.lines },
        allowShort,
      );
      // What stands behind each tender is set here and never changes
      // (INV-9): only a provider can confirm the digital one. All of them
      // wait: the others stand once the payment is confirmed.
      await tx.saleTender.createMany({
        data: record.tenders.map((tender) => ({
          amount: tender.amount,
          businessId,
          evidenceClass: evidenceOf(tender.method),
          id: tender.id,
          method: tender.method,
          reference: isDigital(tender.method) ? null : tender.reference,
          saleId: record.saleId,
          status: "PENDING" as const,
        })),
      });
      await writeAudit(tx, {
        action: "sale.created",
        actor: { id: seller.personId, type: "PERSON" },
        after: { number: record.number, total: record.total.toString() },
        ...(deviceId ? { deviceId } : {}),
        realm: deviceId ? "APP" : "WEB",
        resource: { id: record.saleId, type: "sale" },
      });
      return {
        expiresAt: expiresAt.toISOString(),
        payToken,
        saleCode,
        saleId: record.saleId,
      };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // The sale's code is one a waiting sale already has: draw another. Or
    // the same request is racing itself, and the second look finds it.
    if (!again) return createDigitalSale(device, record, now, true);
    // The sale number is taken by another sale.
    throw new AppError("CONFLICT", `sale ${record.saleId} or its number`);
  }
}
