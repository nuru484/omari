import {
  AppError,
  can,
  checkRefunds,
  localPhone,
  type MemberRole,
  type Permission,
  Money,
  newId,
  Quantity,
  type ReturnInput,
  returnNeedsApproval,
  returnValue,
  splitTax,
  sumTaxParts,
  taxPartFromWire,
  taxPartToWire,
  type ReturnView,
  toBaseQuantity,
  zTaxPartWire,
} from "@omari/core";
import { z } from "zod";

import { Prisma } from "../../../generated/prisma/client";

import type { DeviceContext } from "../devices";

import { writeAudit } from "../../platform/audit";
import { authorize, requireTrading, withActor } from "../../platform/authz";
import { type Tx, withTenant } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { moveStock } from "../stock";
import { returnPlan } from "./batches";
import { sellerOf } from "./seller";

const PERMISSION = "sale.return_within_limit";

/** Whoever records a return: a member at a counter phone, or signed in on the web. */
export interface Returner {
  deviceId?: string;
  /** Throws unless they may act at the sale's branch. */
  mayActAt: (branchId: string) => void;
  membershipId: string;
  permissions: readonly Permission[];
  personId: string;
  role: MemberRole;
  via: "APP" | "WEB";
}

const RETURN = {
  createdAt: true,
  creator: { select: { name: true, person: { select: { phone: true } } } },
  id: true,
  lines: {
    orderBy: { id: "asc" },
    select: {
      amount: true,
      count: true,
      restocked: true,
      saleLine: {
        select: {
          nameSnapshot: true,
          variant: { select: { product: { select: { kind: true } } } },
        },
      },
      saleLineId: true,
    },
  },
  note: true,
  reason: true,
  refunds: { orderBy: { id: "asc" }, select: { amount: true, method: true } },
  saleId: true,
  total: true,
} satisfies Prisma.SaleReturnSelect;

const toView = (
  row: Prisma.SaleReturnGetPayload<{ select: typeof RETURN }>,
): ReturnView => ({
  at: row.createdAt.toISOString(),
  by: row.creator.name ?? localPhone(row.creator.person.phone),
  id: row.id,
  lines: row.lines.map((line) => ({
    amount: line.amount.toString(),
    count: line.count.toString(),
    ...(line.saleLine.variant.product.kind === "RECIPE"
      ? { made: true as const }
      : {}),
    name: line.saleLine.nameSnapshot,
    restocked: line.restocked,
    saleLineId: line.saleLineId,
  })),
  note: row.note,
  reason: row.reason,
  refunds: row.refunds.map((refund) => ({
    amount: refund.amount.toString(),
    method: refund.method,
  })),
  total: row.total.toString(),
});

/** A sale's returns, oldest first. */
export const returnsOf = async (
  tx: Tx,
  businessId: string,
  saleId: string,
): Promise<ReturnView[]> =>
  (
    await tx.saleReturn.findMany({
      orderBy: { id: "asc" },
      select: RETURN,
      where: { businessId, saleId },
    })
  ).map(toView);

/**
 * What can still be given back of a sale, of each kind (design 7.16):
 * what it put on credit less what returns took off, and what was paid in
 * money less what returns gave back.
 */
export async function refundRoom(
  tx: Tx,
  businessId: string,
  sale: { id: string; total: bigint },
): Promise<{ credit: Money; paid: Money }> {
  const [onCredit, given] = [
    await tx.saleTender.aggregate({
      _sum: { amount: true },
      where: { businessId, method: "CREDIT", saleId: sale.id },
    }),
    await tx.refund.groupBy({
      _sum: { amount: true },
      by: ["method"],
      where: { businessId, return: { saleId: sale.id } },
    }),
  ];
  const charged = onCredit._sum.amount ?? 0n;
  const back = (credit: boolean) =>
    given
      .filter((group) => (group.method === "CREDIT_REDUCTION") === credit)
      .reduce((sum, group) => sum + (group._sum.amount ?? 0n), 0n);
  return {
    credit: Money.of(charged - back(true)),
    paid: Money.of(sale.total - charged - back(false)),
  };
}

/**
 * Records goods coming back, inside the caller's transaction (design
 * 7.16). The sale is never touched (INV-3): the return, its lines and its
 * refunds are new rows, all at once or not at all.
 *
 * - no more of a line comes back than was sold less earlier returns;
 * - each part is worth its share of what the line cost, to the pesewa;
 * - the refunds give back exactly that, with no more off credit than the
 *   sale put on it and no more in money than was paid;
 * - what is restocked goes back on the shelf through the ledger, at what
 *   it cost when sold; what is damaged moves no stock;
 * - credit given back comes off the customer's credit book;
 * - a return past the business's window or over its limit needs a
 *   manager's approval by PIN, unless a manager records it (design 6.4).
 *
 * A sale that was an amount alone comes back whole, once. Sent twice, a
 * return is recorded once.
 */
export async function returnSale(
  tx: Tx,
  businessId: string,
  by: Returner,
  saleId: string,
  input: ReturnInput,
  now: Date = new Date(),
): Promise<ReturnView> {
  // One return of a sale at a time: the sums below must not move.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${saleId}, 0))`;
  const again = await tx.saleReturn.findFirst({
    select: RETURN,
    where: { businessId, id: input.id },
  });
  if (again) {
    if (again.saleId !== saleId)
      throw new AppError("CONFLICT", "that return is of another sale");
    return toView(again);
  }

  const sale = await tx.sale.findFirst({
    select: {
      branchId: true,
      customerId: true,
      id: true,
      lines: {
        select: {
          costSnapshot: true,
          count: true,
          factor: true,
          id: true,
          lineTotal: true,
          tax: true,
          taxParts: true,
          recipeVersion: {
            select: {
              components: { select: { quantity: true, variantId: true } },
            },
          },
          returned: { select: { count: true } },
          variant: { select: { product: { select: { kind: true } } } },
          variantId: true,
        },
      },
      number: true,
      occurredAt: true,
      returns: { select: { total: true } },
      status: true,
      tax: true,
      taxParts: true,
      total: true,
    },
    where: { businessId, id: saleId },
  });
  if (!sale) throw new AppError("NOT_FOUND", "no such sale");
  by.mayActAt(sale.branchId);
  if (sale.status !== "COMPLETED")
    throw new AppError("CONFLICT", "only a completed sale is returned");

  const ids = input.lines.map((line) => line.saleLineId);
  if (new Set(ids).size !== ids.length)
    throw new AppError("VALIDATION_FAILED", "a line is returned once a time");
  // A sale with no lines is an amount alone that has had no products
  // attached: it comes back whole. Any other names what comes back.
  const lineless = sale.lines.length === 0;
  if (lineless !== (input.lines.length === 0))
    throw new AppError("VALIDATION_FAILED", "a return names its lines");

  const lines = input.lines.map((line) => {
    const sold = sale.lines.find((one) => one.id === line.saleLineId);
    if (!sold) throw new AppError("NOT_FOUND", "a line of that sale");
    const returned = Quantity.of(
      sold.returned.reduce((sum, part) => sum + part.count, 0n),
    );
    if (line.count <= 0n || returned + line.count > sold.count)
      throw new AppError("RETURN_EXCEEDS_SALE", `line ${sold.id}`);
    const factor = Quantity.of(sold.factor);
    return {
      ...line,
      amount: returnValue(
        {
          count: Quantity.of(sold.count),
          lineTotal: Money.of(sold.lineTotal),
          returned,
        },
        line.count,
      ),
      // Its share of the line's tax, by the same running-total sum: over
      // several returns the tax that goes back is the tax that was charged.
      tax: returnValue(
        {
          count: Quantity.of(sold.count),
          lineTotal: Money.of(sold.tax),
          returned,
        },
        line.count,
      ),
      // The same running-total sum as the amount, so what goes back on
      // the shelf over several returns is what left it, exactly.
      baseQuantity:
        toBaseQuantity(Quantity.of(returned + line.count), factor) -
        toBaseQuantity(returned, factor),
      sold,
    };
  });
  // A sale with no lines comes back whole, and only once.
  const alreadyBack = sale.returns.reduce((sum, one) => sum + one.total, 0n);
  const total = lineless
    ? Money.of(sale.total - alreadyBack)
    : Money.sum(lines.map((line) => line.amount));
  if (lineless && total <= 0n)
    throw new AppError("RETURN_EXCEEDS_SALE", `sale ${sale.id}`);

  // The tax that goes back, by rule: each line's share split over the
  // rules it was charged by, or all of it for a sale with no lines.
  const partsOf = (value: unknown) => z.array(zTaxPartWire).parse(value ?? []);
  const backParts = lineless
    ? partsOf(sale.taxParts).map(taxPartFromWire)
    : sumTaxParts(
        lines.map(
          (line) => splitTax(line.tax, partsOf(line.sold.taxParts)).parts,
        ),
      );
  const taxBack = backParts.reduce((sum, part) => sum + part.amount, 0n);

  const wrong = checkRefunds(
    total,
    input.refunds,
    await refundRoom(tx, businessId, sale),
  );
  if (wrong) throw new AppError(wrong, `refunds of return ${input.id}`);

  const settings = await tx.businessSettings.findUnique({
    select: { returnLimit: true, returnWindowDays: true },
    where: { businessId },
  });
  let approvedBy: null | string = null;
  if (
    returnNeedsApproval(by, {
      limit: Money.of(settings?.returnLimit ?? 20_000n),
      now,
      soldAt: sale.occurredAt,
      total,
      windowDays: settings?.returnWindowDays ?? 7,
    })
  ) {
    const override = input.overrideId
      ? await tx.saleOverride.findFirst({
          select: { approvedBy: true, id: true },
          where: {
            businessId,
            expiresAt: { gte: now },
            givenTo: by.membershipId,
            id: input.overrideId,
            usedBy: null,
          },
        })
      : null;
    const used = override
      ? await tx.saleOverride.updateMany({
          data: { usedAt: now, usedBy: input.id },
          where: { businessId, id: override.id, usedBy: null },
        })
      : { count: 0 };
    if (!override || used.count !== 1)
      throw new AppError("APPROVAL_REQUIRED", `return of sale ${sale.id}`);
    approvedBy = override.approvedBy;
  }

  await tx.saleReturn.create({
    data: {
      approvedBy,
      branchId: sale.branchId,
      businessId,
      createdAt: now,
      createdBy: by.membershipId,
      id: input.id,
      note: input.note,
      reason: input.reason,
      saleId: sale.id,
      tax: taxBack,
      taxParts:
        taxBack === 0n
          ? Prisma.DbNull
          : (backParts.map(taxPartToWire) as unknown as Prisma.InputJsonValue),
      total,
    },
  });
  // One at a time: each line's guard in the database reads the others.
  for (const line of lines)
    await tx.saleReturnLine.create({
      data: {
        amount: line.amount,
        baseQuantity: line.baseQuantity,
        businessId,
        count: line.count,
        id: line.id,
        // For a made-to-order item, whether its ingredients went back.
        restocked:
          line.sold.variant.product.kind === "RECIPE"
            ? line.ingredientsBack
            : line.restock,
        returnId: input.id,
        saleLineId: line.saleLineId,
        tax: line.tax,
      },
    });
  if (input.refunds.length > 0)
    await tx.refund.createMany({
      data: input.refunds.map((refund) => ({
        amount: refund.amount,
        businessId,
        id: refund.id,
        method: refund.method,
        returnId: input.id,
      })),
    });

  // What goes back on the shelf. Counted stock returns to the batches the
  // line was sold from (design 7.6). A made-to-order item puts nothing
  // back by itself: only where a manager says the ingredients were not
  // used do they return, as the line's recipe took them (design 7.7).
  const made = (line: (typeof lines)[number]) =>
    line.sold.variant.product.kind === "RECIPE";
  const back = lines.filter((line) =>
    made(line)
      ? line.ingredientsBack
      : line.restock && line.sold.variant.product.kind === "STOCKED",
  );
  if (back.some(made) && !can(by, "sale.return_any"))
    throw new AppError(
      "FORBIDDEN",
      "only a manager puts a made item's ingredients back",
    );
  const moves: {
    batchId: null | string;
    lineId: string;
    quantity: bigint;
    unitCost: bigint | null;
    variantId: string;
  }[] = [];
  for (const line of back)
    if (!made(line))
      for (const part of await returnPlan(
        tx,
        businessId,
        line.saleLineId,
        line.baseQuantity,
      ))
        moves.push({
          ...part,
          lineId: line.id,
          unitCost: line.sold.costSnapshot,
          variantId: line.sold.variantId,
        });
    else
      for (const one of line.sold.recipeVersion?.components ?? []) {
        const quantity = toBaseQuantity(
          Quantity.of(line.baseQuantity),
          Quantity.of(one.quantity),
        );
        // It comes back at no cost of its own: the average stays as it is.
        if (quantity > 0n)
          moves.push({
            batchId: null,
            lineId: line.id,
            quantity,
            unitCost: null,
            variantId: one.variantId,
          });
      }
  // Positions in one order, like everything that moves stock.
  moves.sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const move of moves)
    await moveStock(tx, {
      batchId: move.batchId,
      branchId: sale.branchId,
      businessId,
      ...(by.deviceId ? { deviceId: by.deviceId } : {}),
      occurredAt: now,
      quantity: move.quantity,
      sourceId: input.id,
      sourceLineId: move.lineId,
      sourceType: "sale_return",
      type: "RETURN",
      unitCost: move.unitCost,
      variantId: move.variantId,
    });

  const offCredit = Money.sum(
    input.refunds
      .filter((refund) => refund.method === "CREDIT_REDUCTION")
      .map((refund) => refund.amount),
  );
  if (offCredit > 0n && sale.customerId) {
    await tx.creditEntry.create({
      data: {
        amount: 0n - offCredit,
        businessId,
        customerId: sale.customerId,
        id: newId(),
        occurredAt: now,
        saleId: sale.id,
        type: "RETURN",
      },
    });
    await tx.customer.update({
      data: { balance: { decrement: offCredit } },
      where: {
        businessId_id: { businessId, id: sale.customerId },
      },
    });
  }

  await writeAudit(tx, {
    action: "sale.returned",
    actor: { id: by.personId, type: "PERSON" },
    after: {
      approvedBy,
      lines: lines.length,
      reason: input.reason,
      refunds: input.refunds.map((refund) => ({
        amount: Money.toWire(refund.amount),
        method: refund.method,
      })),
      restocked: back.length,
      total: Money.toWire(total),
    },
    businessId,
    ...(by.deviceId ? { deviceId: by.deviceId } : {}),
    realm: by.via,
    ...(input.note ? { reason: input.note } : {}),
    resource: { id: sale.id, type: "sale" },
  });
  await appendEvent(tx, {
    aggregateId: sale.id,
    aggregateType: "sale",
    payload: {
      branchId: sale.branchId,
      businessId,
      returnId: input.id,
      saleId: sale.id,
      total: Money.toWire(total),
    },
    type: "sale.returned",
  });

  return toView(
    await tx.saleReturn.findFirstOrThrow({
      select: RETURN,
      where: { businessId, id: input.id },
    }),
  );
}

/**
 * A return taken at a counter phone, as whoever is active on it: any sale
 * of the phone's own branch, whoever made it.
 */
export const returnAtCounter = (
  device: DeviceContext,
  saleId: string,
  input: ReturnInput,
  staffId: string | undefined,
): Promise<ReturnView> =>
  withTenant(device.businessId, async (tx) => {
    const seller = await sellerOf(tx, device, staffId, PERMISSION);
    return returnSale(
      tx,
      device.businessId,
      {
        deviceId: device.deviceId,
        mayActAt: (branchId) => {
          if (branchId !== device.branchId)
            throw new AppError("NOT_FOUND", "a sale of another branch");
        },
        membershipId: seller.membershipId,
        personId: seller.personId,
        permissions: seller.permissions,
        role: seller.role,
        via: "APP",
      },
      saleId,
      input,
    );
  });

/** A return recorded by a member signed in, on the web: in the branches they work in. */
export const returnByMember = (
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
  saleId: string,
  input: ReturnInput,
): Promise<ReturnView> =>
  withActor(session, businessId, PERMISSION, (tx, actor) => {
    requireTrading(actor);
    return returnSale(
      tx,
      businessId,
      {
        mayActAt: (branchId) => {
          authorize(actor, PERMISSION, { branchId, businessId });
        },
        membershipId: actor.membershipId,
        personId: actor.personId,
        permissions: actor.permissions,
        role: actor.role,
        via: actor.via,
      },
      saleId,
      input,
    );
  });
