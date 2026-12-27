import {
  AppError,
  can,
  Cost,
  isLow,
  localPhone,
  Money,
  type MovementType,
  type MovementView,
  Quantity,
  type ReceiptRow,
  type ReceiptView,
  type StockRow,
} from "@omari/core";

import { pageSize } from "../../platform/page-size";
import { type Actor, authorize, withActor } from "../../platform/authz";
import { readReceipt } from "./change-stock.usecase";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

interface PositionFacts {
  averageCost: bigint | null;
  onHand: bigint;
  reorderAt: bigint | null;
}

/** One row of stock, with cost and value only for who may see cost (design 6.13). */
function toRow(
  actor: Actor,
  variant: {
    baseUnit: string;
    id: string;
    name: null | string;
    product: { id: string; name: string };
  },
  position: PositionFacts | undefined,
): StockRow {
  const onHand = position?.onHand ?? 0n;
  const average = position?.averageCost ?? null;
  return {
    baseUnit: variant.baseUnit,
    low: isLow(onHand, position?.reorderAt ?? null),
    onHand: onHand.toString(),
    product: variant.product.name,
    productId: variant.product.id,
    reorderAt: position?.reorderAt?.toString() ?? null,
    variant: variant.name,
    variantId: variant.id,
    ...(can(actor, "cost.view")
      ? {
          averageCost: average?.toString() ?? null,
          value:
            average === null || onHand <= 0n
              ? null
              : Money.toWire(Cost.value(Cost.of(average), Quantity.of(onHand))),
        }
      : {}),
  };
}

const VARIANT = {
  baseUnit: true,
  id: true,
  name: true,
  product: { select: { id: true, name: true } },
} as const;
/** What is counted and in use. */
const COUNTED = {
  product: { kind: "STOCKED", status: "ACTIVE" },
  status: "ACTIVE",
} as const;

/**
 * The stock of one branch, by product name, 50 at a time (UI-SPEC 4.2 items
 * 70, 84): everything counted and in use, with nothing in stock shown as
 * nothing. `low` keeps only what is at or under its reorder level.
 */
export const listStock = (
  session: Session,
  businessId: string,
  filter: { after?: string; branchId: string; low?: "1"; search?: string },
): Promise<{ next: null | string; stock: StockRow[] }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { after, branchId, search } = filter;
    authorize(actor, "stock.view", { branchId, businessId });
    const named = search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            {
              product: {
                name: { contains: search, mode: "insensitive" as const },
              },
            },
            { units: { some: { barcode: search, status: "ACTIVE" as const } } },
          ],
        }
      : {};
    const rows = await tx.variant.findMany({
      orderBy: [{ product: { name: "asc" } }, { id: "asc" }],
      select: {
        ...VARIANT,
        stockPositions: {
          select: { averageCost: true, onHand: true, reorderAt: true },
          where: { branchId },
        },
      },
      take: pageSize() + 1,
      where: {
        businessId,
        ...COUNTED,
        ...named,
        ...(filter.low
          ? {
              stockPositions: {
                some: {
                  branchId,
                  onHand: { lte: tx.stockPosition.fields.reorderAt },
                  reorderAt: { not: null },
                },
              },
            }
          : {}),
      },
      ...(after
        ? { cursor: { businessId_id: { businessId, id: after } }, skip: 1 }
        : {}),
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      stock: page.map((row) => toRow(actor, row, row.stockPositions[0])),
    };
  });

/**
 * One item's stock (items 71, 78): where it is, branch by branch, for the
 * branches the member works in.
 */
export const stockItem = (
  session: Session,
  businessId: string,
  variantId: string,
): Promise<{ positions: ({ branchId: string } & StockRow)[] }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const variant = await tx.variant.findUnique({
      select: {
        ...VARIANT,
        stockPositions: {
          orderBy: { branchId: "asc" },
          select: {
            averageCost: true,
            branchId: true,
            onHand: true,
            reorderAt: true,
          },
          ...(actor.branches === "ALL"
            ? {}
            : { where: { branchId: { in: [...actor.branches] } } }),
        },
      },
      where: { businessId_id: { businessId, id: variantId } },
    });
    if (!variant) throw new AppError("NOT_FOUND", "no such item");
    return {
      positions: variant.stockPositions.map((position) => ({
        branchId: position.branchId,
        ...toRow(actor, variant, position),
      })),
    };
  });

/**
 * The ledger (items 71, 85): every movement, newest first, 50 at a time,
 * each naming what caused it. A member of some branches reads only those.
 */
export const listMovements = (
  session: Session,
  businessId: string,
  filter: {
    after?: string;
    branchId?: string;
    type?: MovementType;
    variantId?: string;
  },
): Promise<{ movements: MovementView[]; next: null | string }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { after, branchId, type, variantId } = filter;
    if (branchId) authorize(actor, "stock.view", { branchId, businessId });
    const costs = can(actor, "cost.view");
    const rows = await tx.stockMovement.findMany({
      orderBy: { id: "desc" },
      select: {
        branchId: true,
        id: true,
        occurredAt: true,
        quantity: true,
        sourceId: true,
        sourceType: true,
        type: true,
        unitCost: true,
        variant: {
          select: { name: true, product: { select: { name: true } } },
        },
        variantId: true,
      },
      take: pageSize() + 1,
      where: {
        businessId,
        ...(branchId
          ? { branchId }
          : actor.branches === "ALL"
            ? {}
            : { branchId: { in: [...actor.branches] } }),
        ...(type ? { type } : {}),
        ...(variantId ? { variantId } : {}),
        ...(after ? { id: { lt: after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    return {
      movements: page.map((row) => ({
        branchId: row.branchId,
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        product: row.variant.product.name,
        quantity: row.quantity.toString(),
        sourceId: row.sourceId,
        sourceType: row.sourceType,
        type: row.type,
        variant: row.variant.name,
        variantId: row.variantId,
        ...(costs ? { unitCost: row.unitCost?.toString() ?? null } : {}),
      })),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });

/** What came in, newest first, 50 at a time (item 86). */
export const listReceipts = (
  session: Session,
  businessId: string,
  filter: { after?: string; branchId?: string; supplierId?: string },
): Promise<{ next: null | string; receipts: ReceiptRow[] }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { after, branchId } = filter;
    if (branchId) authorize(actor, "stock.view", { branchId, businessId });
    const rows = await tx.stockReceipt.findMany({
      orderBy: { id: "desc" },
      select: {
        branchId: true,
        id: true,
        lines: { select: { cost: true, count: true } },
        receivedAt: true,
        receivedBy: true,
        receivedOn: true,
        reference: true,
        supplier: true,
        supplierId: true,
      },
      take: pageSize() + 1,
      where: {
        businessId,
        ...(branchId
          ? { branchId }
          : actor.branches === "ALL"
            ? {}
            : { branchId: { in: [...actor.branches] } }),
        ...(filter.supplierId ? { supplierId: filter.supplierId } : {}),
        ...(after ? { id: { lt: after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    const costs = can(actor, "cost.view");
    const members = await tx.membership.findMany({
      select: { id: true, name: true, person: { select: { phone: true } } },
      where: {
        businessId,
        id: { in: [...new Set(page.map((row) => row.receivedBy))] },
      },
    });
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      receipts: page.map((row) => {
        const by = members.find((member) => member.id === row.receivedBy);
        return {
          branchId: row.branchId,
          by: by ? (by.name ?? localPhone(by.person.phone)) : null,
          id: row.id,
          lines: row.lines.length,
          receivedAt: row.receivedAt.toISOString(),
          receivedOn: (row.receivedOn ?? row.receivedAt)
            .toISOString()
            .slice(0, 10),
          reference: row.reference,
          supplier: row.supplier,
          supplierId: row.supplierId,
          ...(costs
            ? {
                total: row.lines
                  .reduce(
                    (sum, line) =>
                      sum +
                      Money.times(
                        Money.of(line.cost ?? 0n),
                        Quantity.of(line.count),
                      ),
                    0n,
                  )
                  .toString(),
              }
            : {}),
        };
      }),
    };
  });

export const getReceipt = (
  session: Session,
  businessId: string,
  receiptId: string,
): Promise<ReceiptView> =>
  withActor(session, businessId, "stock.view", (tx, actor) =>
    readReceipt(tx, actor, receiptId),
  );
