import { newId } from "@omari/core";

import type { Tx } from "../../platform/db";
import type { Sold } from "../stock";

/*
 * What a sale keeps about the batches its goods came from (design 7.6).
 * The stock ledger decides which batches; a sale records it per line, and
 * says on itself when stock past its date was sold or the batches on
 * record held less than was sold.
 */

/** The flags a sold line puts on its sale. */
export const batchFlags = (sold: Sold): string[] => [
  ...(sold.expired ? ["EXPIRED_STOCK"] : []),
  ...(sold.short ? ["BATCH_SHORT"] : []),
];

/**
 * Keeps which batch each sold line came from, once the lines exist. A line
 * of a product that tracks no batches keeps nothing: there is nothing to say.
 */
export async function keepAllocations(
  tx: Tx,
  businessId: string,
  taken: ReadonlyMap<string, Sold>,
): Promise<void> {
  const rows = [...taken].flatMap(([saleLineId, sold]) =>
    sold.allocations.some((one) => one.batchId !== null) || sold.short
      ? sold.allocations.map((one) => ({
          batchId: one.batchId,
          businessId,
          id: newId(),
          quantity: one.quantity,
          saleLineId,
        }))
      : [],
  );
  if (rows.length > 0) await tx.saleLineAllocation.createMany({ data: rows });
}

/** Where an allocation stands in the order a sale takes stock (design 7.6). */
const takenOrder = (one: {
  batch: { expiresOn: Date | null } | null;
  batchId: null | string;
}): number =>
  one.batchId === null
    ? Number.NEGATIVE_INFINITY
    : (one.batch?.expiresOn?.getTime() ?? Number.POSITIVE_INFINITY);

/**
 * Where returned goods go back to (design 7.6): the batches the line was
 * sold from, the one with the latest last day first, each for no more than
 * was taken from it less what earlier returns already put back. A line sold
 * with no batch comes back with none.
 */
export async function returnPlan(
  tx: Tx,
  businessId: string,
  saleLineId: string,
  quantity: bigint,
): Promise<{ batchId: null | string; quantity: bigint }[]> {
  const rows = await tx.saleLineAllocation.findMany({
    select: {
      batch: { select: { expiresOn: true } },
      batchId: true,
      quantity: true,
    },
    where: { businessId, saleLineId },
  });
  if (rows.length === 0) return [{ batchId: null, quantity }];
  // Goods that do not expire first, then the latest last day, and stock
  // with no batch last: what comes back is most likely the freshest sold.
  const taken = rows.sort(
    (a, b) =>
      takenOrder(b) - takenOrder(a) ||
      (b.batchId ?? "").localeCompare(a.batchId ?? ""),
  );
  const earlier = await tx.saleReturnLine.findMany({
    select: { id: true },
    where: { businessId, restocked: true, saleLineId },
  });
  const back = await tx.stockMovement.groupBy({
    _sum: { quantity: true },
    by: ["batchId"],
    orderBy: { batchId: "asc" },
    where: {
      businessId,
      sourceLineId: { in: earlier.map((line) => line.id) },
      sourceType: "sale_return",
      type: "RETURN",
    },
  });
  const returned = new Map(
    back.map((one) => [one.batchId, one._sum.quantity ?? 0n]),
  );
  const plan: { batchId: null | string; quantity: bigint }[] = [];
  let left = quantity;
  for (const one of taken) {
    const room = one.quantity - (returned.get(one.batchId) ?? 0n);
    const put = room < left ? room : left;
    if (put <= 0n) continue;
    plan.push({ batchId: one.batchId, quantity: put });
    left -= put;
  }
  // More than the allocations account for: back with no batch.
  if (left > 0n) {
    const loose = plan.find((one) => one.batchId === null);
    if (loose) loose.quantity += left;
    else plan.push({ batchId: null, quantity: left });
  }
  return plan;
}
