import {
  AppError,
  can,
  Money,
  newId,
  type ReceiptInput,
  type RestockRow,
  type SupplierInput,
  type SupplierRow,
  type SupplierView,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { imageUrlOf } from "../catalogue";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** More than any shop here buys from; the search finds the rest. */
const MOST = 200;

/** Suppliers with what they brought: at every branch this person works in. */
async function rowsOf(
  tx: Tx,
  actor: Actor,
  where: Prisma.SupplierWhereInput,
): Promise<SupplierView[]> {
  const { businessId } = actor;
  const suppliers = await tx.supplier.findMany({
    orderBy: { name: "asc" },
    take: MOST,
    where: { ...where, businessId },
  });
  const brought =
    suppliers.length === 0
      ? []
      : await tx.$queryRaw<
          { deliveries: number; id: string; last: Date; spent: bigint }[]
        >`
          SELECT r.supplier_id AS id, count(*)::int AS deliveries,
            max(COALESCE(r.received_on, r.received_at::date)) AS last,
            COALESCE(sum(l.cost), 0)::bigint AS spent
          FROM stock_receipt r
          CROSS JOIN LATERAL (
            SELECT sum(round(n.cost * n.count / 1000.0)) AS cost
            FROM stock_receipt_line n
            WHERE n.business_id = r.business_id AND n.receipt_id = r.id
          ) l
          WHERE r.business_id = ${businessId}::uuid
            AND r.supplier_id IN (${Prisma.join(suppliers.map((one) => Prisma.sql`${one.id}::uuid`))})
            ${actor.branches === "ALL" ? Prisma.empty : Prisma.sql`AND r.branch_id = ANY(${[...actor.branches]}::uuid[])`}
          GROUP BY r.supplier_id`;
  const costs = can(actor, "cost.view");
  return suppliers.map((one) => {
    const from = brought.find(({ id }) => id === one.id);
    return {
      archived: one.archivedAt !== null,
      contact: one.contact,
      deliveries: from?.deliveries ?? 0,
      id: one.id,
      lastOn: from?.last.toISOString().slice(0, 10) ?? null,
      location: one.location,
      name: one.name,
      note: one.note,
      phone: one.phone,
      ...(costs ? { spent: (from?.spent ?? 0n).toString() } : {}),
    };
  });
}

/** Who the business buys from, by name. */
export const listSuppliers = (
  session: Session,
  businessId: string,
  filter: { archived?: "1" | undefined; search?: string | undefined },
): Promise<{ suppliers: SupplierRow[] }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { search } = filter;
    const found = await rowsOf(tx, actor, {
      archivedAt: filter.archived ? { not: null } : null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { contact: { contains: search, mode: "insensitive" } },
              { location: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    });
    return { suppliers: found.map(({ note: _note, ...row }) => row) };
  });

async function one(tx: Tx, actor: Actor, id: string): Promise<SupplierView> {
  const [found] = await rowsOf(tx, actor, { id });
  if (!found) throw new AppError("NOT_FOUND", "no such supplier");
  return found;
}

export const readSupplier = (
  session: Session,
  businessId: string,
  supplierId: string,
): Promise<SupplierView> =>
  withActor(session, businessId, "stock.view", (tx, actor) =>
    one(tx, actor, supplierId),
  );

const taken = (error: unknown) =>
  isUniqueViolation(error)
    ? new AppError("SUPPLIER_EXISTS", "a supplier has that name")
    : error;

export async function addSupplier(
  session: Session,
  businessId: string,
  input: SupplierInput,
): Promise<SupplierView> {
  try {
    return await withActor(
      session,
      businessId,
      "stock.receive",
      async (tx, actor) => {
        requireTrading(actor);
        const again = await tx.supplier.count({
          where: { businessId, id: input.id },
        });
        if (again > 0) return one(tx, actor, input.id);
        await tx.supplier.create({
          data: { ...input, businessId, createdBy: actor.membershipId },
        });
        await writeAudit(tx, {
          action: "supplier.added",
          actor: { id: actor.personId, type: "PERSON" },
          after: { name: input.name },
          realm: actor.via,
          resource: { id: input.id, type: "supplier" },
        });
        return one(tx, actor, input.id);
      },
    );
  } catch (error) {
    throw taken(error);
  }
}

/** Puts a supplier's details right. Deliveries keep the name they came under. */
export async function editSupplier(
  session: Session,
  businessId: string,
  supplierId: string,
  edit: Omit<SupplierInput, "id">,
): Promise<SupplierView> {
  try {
    return await withActor(
      session,
      businessId,
      "stock.receive",
      async (tx, actor) => {
        requireTrading(actor);
        const before = await one(tx, actor, supplierId);
        await tx.supplier.update({
          data: { ...edit, updatedAt: new Date() },
          where: { businessId_id: { businessId, id: supplierId } },
        });
        await writeAudit(tx, {
          action: "supplier.changed",
          actor: { id: actor.personId, type: "PERSON" },
          after: { name: edit.name },
          before: { name: before.name },
          realm: actor.via,
          resource: { id: supplierId, type: "supplier" },
        });
        return one(tx, actor, supplierId);
      },
    );
  } catch (error) {
    throw taken(error);
  }
}

/** Takes one out of the lists to choose from, or puts it back. Its deliveries stay. */
export const archiveSupplier = (
  session: Session,
  businessId: string,
  supplierId: string,
  archived: boolean,
): Promise<void> =>
  withActor(session, businessId, "stock.receive", async (tx, actor) => {
    requireTrading(actor);
    const { name } = await one(tx, actor, supplierId);
    const now = new Date();
    await tx.supplier.update({
      data: { archivedAt: archived ? now : null, updatedAt: now },
      where: { businessId_id: { businessId, id: supplierId } },
    });
    await writeAudit(tx, {
      action: archived ? "supplier.archived" : "supplier.restored",
      actor: { id: actor.personId, type: "PERSON" },
      after: { name },
      realm: actor.via,
      resource: { id: supplierId, type: "supplier" },
    });
  });

/**
 * Who a delivery came from: the supplier chosen, or by its name from an app
 * that only types one, added the first time it is heard.
 */
export async function supplierOf(
  tx: Tx,
  actor: Actor,
  input: Pick<ReceiptInput, "supplier" | "supplierId">,
): Promise<null | { id: string; name: string }> {
  const { businessId } = actor;
  if (input.supplierId) {
    const chosen = await tx.supplier.findUnique({
      select: { id: true, name: true },
      where: { businessId_id: { businessId, id: input.supplierId } },
    });
    if (!chosen) throw new AppError("NOT_FOUND", "no such supplier");
    return chosen;
  }
  if (!input.supplier) return null;
  await tx.$executeRaw`
    INSERT INTO supplier (business_id, id, name, created_by)
    VALUES (${businessId}::uuid, ${newId()}::uuid, ${input.supplier}, ${actor.membershipId}::uuid)
    ON CONFLICT DO NOTHING`;
  return tx.supplier.findFirstOrThrow({
    select: { id: true, name: true },
    where: {
      businessId,
      name: { equals: input.supplier, mode: "insensitive" },
    },
  });
}

/** Enough to choose from; typing more of the name finds the rest. */
const SHOWN = 40;

/** What can be received at a branch, each way it is packed on a line of its own. */
export const restockable = (
  session: Session,
  businessId: string,
  { branchId, search }: { branchId: string; search?: string | undefined },
): Promise<{ exact: boolean; items: RestockRow[] }> =>
  withActor(session, businessId, "stock.receive", async (tx, actor) => {
    authorize(actor, "stock.receive", { branchId, businessId });
    const product = { kind: "STOCKED" as const, status: "ACTIVE" as const };
    const read = (where: Prisma.SellingUnitWhereInput) =>
      tx.sellingUnit.findMany({
        orderBy: [
          { variant: { product: { name: "asc" } } },
          { variant: { name: "asc" } },
          { factor: "asc" },
        ],
        select: {
          branchPrices: { select: { price: true }, where: { branchId } },
          factor: true,
          id: true,
          name: true,
          price: true,
          variant: {
            select: {
              baseUnit: true,
              id: true,
              name: true,
              product: {
                select: { imageKey: true, name: true, tracksBatches: true },
              },
            },
          },
        },
        take: SHOWN,
        where: {
          businessId,
          status: "ACTIVE",
          variant: { product, status: "ACTIVE" },
          ...where,
        },
      });
    const scanned = search ? await read({ barcode: search }) : [];
    const like = { contains: search ?? "", mode: "insensitive" as const };
    const units =
      scanned.length > 0
        ? scanned
        : await read(
            search
              ? {
                  variant: {
                    OR: [{ name: like }, { product: { name: like } }],
                    product,
                    status: "ACTIVE",
                  },
                }
              : {},
          );
    const ids = units.map((unit) => unit.variant.id);
    const positions = await tx.stockPosition.findMany({
      select: { onHand: true, variantId: true },
      where: { branchId, businessId, variantId: { in: ids } },
    });
    const costs = can(actor, "cost.view");
    // What a base unit cost the last time any of it came with a cost.
    const last =
      costs && ids.length > 0
        ? await tx.stockReceiptLine.findMany({
            distinct: ["variantId"],
            orderBy: [{ variantId: "asc" }, { receiptId: "desc" }],
            select: { unitCost: true, variantId: true },
            where: {
              businessId,
              unitCost: { not: null },
              variantId: { in: ids },
            },
          })
        : [];
    return {
      exact: scanned.length > 0,
      items: units.map(({ branchPrices, factor, id, name, price, variant }) => {
        const was = last.find((one) => one.variantId === variant.id)?.unitCost;
        return {
          baseUnit: variant.baseUnit,
          factor: factor.toString(),
          imageUrl: imageUrlOf(variant.product.imageKey),
          // A base unit's cost is in thousandths of a pesewa, and so is the factor.
          ...(costs
            ? {
                lastCost:
                  was == null
                    ? null
                    : ((was * factor + 500_000n) / 1_000_000n).toString(),
              }
            : {}),
          name: [variant.product.name, variant.name].filter(Boolean).join(", "),
          onHand: (
            positions.find((one) => one.variantId === variant.id)?.onHand ?? 0n
          ).toString(),
          price: Money.toWire(Money.of(branchPrices[0]?.price ?? price)),
          tracksBatches: variant.product.tracksBatches,
          unit: name,
          unitId: id,
          variantId: variant.id,
        };
      }),
    };
  });
