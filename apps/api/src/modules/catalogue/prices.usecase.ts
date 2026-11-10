import {
  AppError,
  localPhone,
  Money,
  newId,
  type PriceChangeView,
  type ProductView,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { authorize, requireApproved, withActor } from "../../platform/authz";
import { appendEvent } from "../../platform/outbox";
import { readProduct } from "./products.usecase";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/**
 * Gives a branch its own price for a selling unit, or with null takes it
 * back to the business's price (design 7.4). A Manager of some branches
 * prices only in those. The change joins the unit's price history.
 */
export const setBranchPrice = (
  session: Session,
  businessId: string,
  place: { branchId: string; unitId: string },
  price: bigint | null,
): Promise<ProductView> =>
  withActor(session, businessId, "price.manage", async (tx, actor) => {
    requireApproved(actor);
    const { branchId, unitId } = place;
    authorize(actor, "price.manage", { branchId, businessId });
    const [unit, branch] = [
      await tx.sellingUnit.findUnique({
        select: {
          status: true,
          variant: { select: { productId: true } },
        },
        where: { businessId_id: { businessId, id: unitId } },
      }),
      await tx.branch.findUnique({
        select: { status: true },
        where: { businessId_id: { businessId, id: branchId } },
      }),
    ];
    if (unit?.status !== "ACTIVE")
      throw new AppError("NOT_FOUND", "no such selling unit");
    if (branch?.status !== "OPEN")
      throw new AppError("NOT_FOUND", "no such open branch");
    const where = {
      businessId_sellingUnitId_branchId: {
        branchId,
        businessId,
        sellingUnitId: unitId,
      },
    };
    const before = await tx.branchPriceOverride.findUnique({ where });
    const { productId } = unit.variant;
    if ((before?.price ?? null) === price)
      return readProduct(tx, businessId, productId);
    const now = new Date();
    if (price === null) await tx.branchPriceOverride.delete({ where });
    else
      await tx.branchPriceOverride.upsert({
        create: { branchId, businessId, price, sellingUnitId: unitId },
        update: { price, updatedAt: now },
        where,
      });
    await tx.sellingUnitPrice.create({
      data: {
        branchId,
        businessId,
        id: newId(),
        price,
        sellingUnitId: unitId,
        setAt: now,
        setBy: actor.membershipId,
      },
    });
    // The unit is stamped as changed, so the branch's phones pull its price.
    await tx.sellingUnit.update({
      data: { updatedAt: now },
      where: { businessId_id: { businessId, id: unitId } },
    });
    await appendEvent(tx, {
      aggregateId: productId,
      aggregateType: "product",
      payload: { businessId, productId },
      type: "product.changed",
    });
    const wire = (amount: bigint | null | undefined) =>
      amount === null || amount === undefined
        ? null
        : Money.toWire(Money.of(amount));
    await writeAudit(tx, {
      action: "price.branch_changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: { branchId, price: wire(price) },
      before: { branchId, price: wire(before?.price) },
      realm: actor.via,
      resource: { id: unitId, type: "selling_unit" },
    });
    return readProduct(tx, businessId, productId);
  });

/**
 * Every price a product's selling units have had, newest first: the
 * business's price and each branch's own, with who set it.
 *
 * ponytail: the newest 200 changes; a cursor when a product has more.
 */
export const priceHistory = (
  session: Session,
  businessId: string,
  productId: string,
): Promise<PriceChangeView[]> =>
  withActor(session, businessId, "price.manage", async (tx) => {
    await readProduct(tx, businessId, productId);
    const rows = await tx.sellingUnitPrice.findMany({
      orderBy: [{ setAt: "desc" }, { id: "desc" }],
      select: {
        branchId: true,
        id: true,
        price: true,
        setAt: true,
        setBy: true,
        unit: {
          select: { name: true, variant: { select: { name: true } } },
        },
      },
      take: 200,
      where: { businessId, unit: { variant: { productId } } },
    });
    const members = await tx.membership.findMany({
      select: { id: true, name: true, person: { select: { phone: true } } },
      where: {
        businessId,
        id: { in: [...new Set(rows.flatMap((row) => row.setBy ?? []))] },
      },
    });
    return rows.map((row) => {
      const member = members.find((found) => found.id === row.setBy);
      return {
        at: row.setAt.toISOString(),
        branchId: row.branchId,
        by: member ? (member.name ?? localPhone(member.person.phone)) : null,
        id: row.id,
        price: row.price === null ? null : Money.toWire(Money.of(row.price)),
        unit: row.unit.name,
        variant: row.unit.variant.name,
      };
    });
  });
