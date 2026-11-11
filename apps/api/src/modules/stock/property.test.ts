import { AppError, newId, Quantity } from "@omari/core";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { moveStock, sellLines } from "./ledger";
import {
  countStocktake,
  postStocktake,
  startStocktake,
  submitStocktake,
} from "./stocktakes.usecase";
import {
  cancelTransfer,
  receiveTransfer,
  sendTransfer,
} from "./transfers.usecase";

/*
 * Build plan, Phase 5 exit: the stock property test with batches,
 * transfers, stocktakes and recipes, over 10,000 random sequences. Each
 * sequence has two branches of its own and three items: one counted
 * plainly, one that keeps batches, and one made to order from the plain
 * one. Whatever is done, in whatever order, the book must end where a
 * model with no database says it does: every position the sum of its
 * movements (INV-4), every batch the sum of its own and never below
 * nothing, and what leaves one branch arriving at the other or coming back.
 */

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

/**
 * A thousand with every run of the tests. The ten thousand the build plan
 * asks for take about four minutes: `npm run test:stock -w @omari/api`.
 */
const SEQUENCES = Number(process.env.STOCK_SEQUENCES ?? 1000);
/** Two of the plain item go into one made to order. */
const PER_DISH = 2000n;

type Item = "lot" | "plain";
type Step =
  | { batch: 0 | 1 | null; item: Item; kind: "receive"; quantity: bigint }
  | { batch: 0 | 1; counted: bigint; item: Item; kind: "count" }
  | {
      batch: 0 | 1;
      end: "cancel" | "leave" | "receive";
      /** What the destination finds, as a difference from what was sent. */
      found: bigint;
      item: Item;
      kind: "transfer";
      quantity: bigint;
    }
  | { item: "dish" | Item; kind: "sell"; quantity: bigint };

const item = fc.constantFrom<Item>("plain", "lot");
const batch = fc.constantFrom<0 | 1>(0, 1);
const amount = fc.bigInt({ max: 40_000n, min: 1n });
const step: fc.Arbitrary<Step> = fc.oneof(
  {
    arbitrary: fc.record({
      batch: fc.option(batch, { nil: null }),
      item,
      kind: fc.constant("receive" as const),
      quantity: amount,
    }),
    weight: 5,
  },
  {
    arbitrary: fc.record({
      item: fc.constantFrom<"dish" | Item>("plain", "lot", "dish"),
      kind: fc.constant("sell" as const),
      quantity: amount,
    }),
    weight: 5,
  },
  {
    arbitrary: fc.record({
      batch,
      end: fc.constantFrom<"cancel" | "leave" | "receive">(
        "receive",
        "receive",
        "cancel",
        "leave",
      ),
      found: fc.bigInt({ max: 3000n, min: -3000n }),
      item,
      kind: fc.constant("transfer" as const),
      quantity: amount,
    }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      batch,
      counted: fc.bigInt({ max: 60_000n, min: 0n }),
      item,
      kind: fc.constant("count" as const),
    }),
    weight: 1,
  },
);

/** What one branch holds, as the model keeps it. */
interface Held {
  batches: [bigint, bigint];
  lot: bigint;
  plain: bigint;
}
const nothing = (): Held => ({ batches: [0n, 0n], lot: 0n, plain: 0n });

/**
 * The book after a sequence, worked out with no database. `sent` says for
 * each transfer whether the source had the stock to send it.
 */
function expected(steps: readonly Step[]) {
  const a = nothing();
  const b = nothing();
  const sent: boolean[] = [];
  for (const one of steps) {
    if (one.kind === "receive") {
      if (one.item === "plain") a.plain += one.quantity;
      else {
        a.lot += one.quantity;
        if (one.batch !== null) a.batches[one.batch] += one.quantity;
      }
    } else if (one.kind === "sell") {
      if (one.item === "plain") a.plain -= one.quantity;
      else if (one.item === "dish")
        a.plain -= (one.quantity * PER_DISH) / 1000n;
      else {
        // Stock with no batch first, then the batch that expires first;
        // what the batches cannot give leaves with no batch.
        const loose = a.lot - a.batches[0] - a.batches[1];
        let left =
          one.quantity -
          (loose > 0n ? (loose < one.quantity ? loose : one.quantity) : 0n);
        for (const at of [0, 1] as const) {
          const taken = a.batches[at] < left ? a.batches[at] : left;
          a.batches[at] -= taken;
          left -= taken;
        }
        a.lot -= one.quantity;
      }
    } else if (one.kind === "count") {
      if (one.item === "plain") a.plain = one.counted;
      else {
        a.lot += one.counted - a.batches[one.batch];
        a.batches[one.batch] = one.counted;
      }
    } else {
      const has =
        one.item === "plain"
          ? one.quantity <= a.plain
          : one.quantity <= a.lot && one.quantity <= a.batches[one.batch];
      sent.push(has);
      if (!has) continue;
      const found =
        one.quantity + one.found < 0n ? 0n : one.quantity + one.found;
      // It leaves the source at once; then it arrives as found, comes
      // back, or stays on its way, in neither branch.
      const moved = one.end === "receive" ? found : 0n;
      const back = one.end === "cancel" ? 0n : one.quantity;
      if (one.item === "plain") {
        a.plain -= back;
        b.plain += moved;
      } else {
        a.lot -= back;
        a.batches[one.batch] -= back;
        b.lot += moved;
        b.batches[one.batch] += moved;
      }
    }
  }
  return { a, b, sent };
}

/** Rows in, a few thousand at a time, as the owner of the schema under the business's scope. */
async function insert<T>(
  businessId: string,
  rows: T[],
  write: (
    tx: Parameters<Parameters<typeof ownerDb.$transaction>[0]>[0],
    part: T[],
  ) => Promise<unknown>,
) {
  for (let at = 0; at < rows.length; at += 5000)
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
      await write(tx, rows.slice(at, at + 5000));
    });
}

describe("INVARIANT (INV-4) with batches, transfers, stocktakes and recipes", () => {
  it("ends where the model says, over thousands of random sequences", async () => {
    const shop = await createDemoShop(opsDb);
    const { businessId } = shop;
    const session = { personId: shop.personId, via: "WEB" as const };
    const products = { dish: newId(), lot: newId(), plain: newId() };
    await opsDb.product.createMany({
      data: [
        { businessId, id: products.plain, name: "Plain" },
        { businessId, id: products.lot, name: "Lot", tracksBatches: true },
        { businessId, id: products.dish, kind: "RECIPE", name: "Dish" },
      ],
    });
    const sequences = fc.sample(
      fc.array(step, { maxLength: 6, minLength: 1 }),
      {
        numRuns: SEQUENCES,
        seed: 20261111,
      },
    );
    const worlds = sequences.map(() => ({
      a: newId(),
      b: newId(),
      batches: [newId(), newId()] as [string, string],
      dish: newId(),
      lot: newId(),
      plain: newId(),
      recipe: newId(),
    }));
    await insert(businessId, worlds, (tx, part) =>
      tx.branch.createMany({
        data: part.flatMap((w) => [
          { businessId, id: w.a, name: "A" },
          { businessId, id: w.b, name: "B" },
        ]),
      }),
    );
    await insert(businessId, worlds, (tx, part) =>
      tx.variant.createMany({
        data: part.flatMap((w) => [
          { businessId, id: w.plain, productId: products.plain },
          { businessId, id: w.lot, productId: products.lot },
          { businessId, id: w.dish, productId: products.dish },
        ]),
      }),
    );
    // A selling unit of one base unit each, under the variant's own id.
    await insert(businessId, worlds, (tx, part) =>
      tx.sellingUnit.createMany({
        data: part.flatMap((w) =>
          [w.plain, w.lot].map((id) => ({
            businessId,
            factor: 1000n,
            id,
            name: "piece",
            price: 100n,
            variantId: id,
          })),
        ),
      }),
    );
    await insert(businessId, worlds, (tx, part) =>
      tx.batch.createMany({
        data: part.flatMap((w) => [
          {
            businessId,
            expiresOn: new Date("2035-01-31"),
            id: w.batches[0],
            number: "SOONER",
            variantId: w.lot,
          },
          {
            businessId,
            expiresOn: new Date("2035-06-30"),
            id: w.batches[1],
            number: "LATER",
            variantId: w.lot,
          },
        ]),
      }),
    );
    await insert(businessId, worlds, (tx, part) =>
      tx.recipeVersion.createMany({
        data: part.map((w) => ({
          businessId,
          createdBy: shop.membershipId,
          id: w.recipe,
          number: 1,
          variantId: w.dish,
        })),
      }),
    );
    await insert(businessId, worlds, (tx, part) =>
      tx.recipeComponent.createMany({
        data: part.map((w) => ({
          businessId,
          id: newId(),
          quantity: PER_DISH,
          recipeVersionId: w.recipe,
          variantId: w.plain,
        })),
      }),
    );

    const problems: unknown[] = [];
    const run = async (steps: readonly Step[], at: number) => {
      const w = worlds[at];
      if (!w) return;
      const want = expected(steps);
      let transfers = 0;
      for (const one of steps) {
        const variantId = one.item === "dish" ? w.dish : w[one.item];
        if (one.kind === "receive")
          await withTenant(businessId, (tx) =>
            moveStock(tx, {
              batchId:
                one.item === "lot" && one.batch !== null
                  ? w.batches[one.batch]
                  : null,
              branchId: w.a,
              businessId,
              occurredAt: new Date(),
              quantity: one.quantity,
              sourceId: w.a,
              sourceLineId: newId(),
              sourceType: "test",
              type: "RECEIPT",
              unitCost: 100_000n,
              variantId,
            }),
          );
        else if (one.kind === "sell")
          await withTenant(businessId, (tx) =>
            sellLines(
              tx,
              {
                branchId: w.a,
                businessId,
                occurredAt: new Date(),
                sourceId: w.a,
              },
              [{ lineId: newId(), quantity: one.quantity, variantId }],
            ),
          );
        else if (one.kind === "count") {
          const id = newId();
          await startStocktake(session, businessId, {
            branchId: w.a,
            categoryIds: [],
            id,
            note: null,
          });
          await countStocktake(session, businessId, id, {
            counts: [
              {
                batchId: one.item === "lot" ? w.batches[one.batch] : null,
                counted: Quantity.of(one.counted),
                countedAt: new Date().toISOString(),
                variantId,
              },
            ],
          });
          await submitStocktake(session, businessId, id);
          await postStocktake(session, businessId, id);
        } else {
          const id = newId();
          const lineId = newId();
          const should = want.sent[transfers++];
          const went = await sendTransfer(session, businessId, {
            fromBranchId: w.a,
            id,
            lines: [
              {
                batchId: one.item === "lot" ? w.batches[one.batch] : null,
                count: Quantity.of(one.quantity),
                id: lineId,
                unitId: variantId,
              },
            ],
            note: null,
            toBranchId: w.b,
          }).then(
            () => true,
            (error: unknown) => {
              // Refused for stock: more than the branch has, or a batch it
              // never held.
              if (
                error instanceof AppError &&
                ["INSUFFICIENT_STOCK", "VALIDATION_FAILED"].includes(error.code)
              )
                return false;
              throw error;
            },
          );
          if (went !== should) problems.push({ at, should, steps, went });
          if (!went || one.end === "leave") continue;
          if (one.end === "cancel")
            await cancelTransfer(session, businessId, id, "Property test");
          else {
            const found =
              one.quantity + one.found < 0n ? 0n : one.quantity + one.found;
            await receiveTransfer(session, businessId, id, {
              lines:
                found === one.quantity
                  ? []
                  : [
                      {
                        count: Quantity.of(found),
                        id: lineId,
                        reason: "CORRECTION",
                      },
                    ],
            });
          }
        }
      }
    };
    expect(sequences).toHaveLength(SEQUENCES);
    // Ten at a time: the pool's size. Each sequence runs its steps in order.
    for (let at = 0; at < sequences.length; at += 10)
      await Promise.all(
        sequences.slice(at, at + 10).map((steps, n) => run(steps, at + n)),
      );

    const key = (...parts: string[]) => parts.join("|");
    const positions = new Map(
      (
        await opsDb.stockPosition.findMany({
          select: { branchId: true, onHand: true, variantId: true },
          where: { businessId },
        })
      ).map((row) => [key(row.branchId, row.variantId), row.onHand]),
    );
    const inBatches = new Map(
      (
        await opsDb.stockBatchPosition.findMany({
          select: { batchId: true, branchId: true, onHand: true },
          where: { businessId },
        })
      ).map((row) => [key(row.branchId, row.batchId), row.onHand]),
    );
    const moved = new Map(
      (
        await opsDb.stockMovement.groupBy({
          _sum: { quantity: true },
          by: ["branchId", "variantId"],
          orderBy: { variantId: "asc" },
          where: { businessId },
        })
      ).map((row) => [
        key(row.branchId, row.variantId),
        row._sum.quantity ?? 0n,
      ]),
    );
    const movedInBatches = new Map(
      (
        await opsDb.stockMovement.groupBy({
          _sum: { quantity: true },
          by: ["branchId", "batchId"],
          orderBy: { batchId: "asc" },
          where: { batchId: { not: null }, businessId },
        })
      ).map((row) => [
        key(row.branchId, row.batchId ?? ""),
        row._sum.quantity ?? 0n,
      ]),
    );

    sequences.forEach((steps, at) => {
      const w = worlds[at];
      if (!w) return;
      const want = expected(steps);
      for (const [branchId, held] of [
        [w.a, want.a],
        [w.b, want.b],
      ] as const) {
        const got = {
          batches: w.batches.map(
            (id) => inBatches.get(key(branchId, id)) ?? 0n,
          ),
          lot: positions.get(key(branchId, w.lot)) ?? 0n,
          plain: positions.get(key(branchId, w.plain)) ?? 0n,
        };
        const sums = {
          batches: w.batches.map(
            (id) => movedInBatches.get(key(branchId, id)) ?? 0n,
          ),
          lot: moved.get(key(branchId, w.lot)) ?? 0n,
          plain: moved.get(key(branchId, w.plain)) ?? 0n,
        };
        const wanted = { ...held, batches: [...held.batches] };
        if (
          JSON.stringify([got, sums], (_k, v: unknown) =>
            typeof v === "bigint" ? v.toString() : v,
          ) !==
            JSON.stringify([wanted, wanted], (_k, v: unknown) =>
              typeof v === "bigint" ? v.toString() : v,
            ) ||
          got.batches.some((held) => held < 0n)
        )
          problems.push({ at, got, steps, sums, wanted });
      }
      // What is made to order holds no stock of its own.
      if (positions.has(key(w.a, w.dish))) problems.push({ at, dish: true });
    });
    expect(problems.slice(0, 3)).toEqual([]);
    expect(problems).toHaveLength(0);
  }, 900_000);
});
