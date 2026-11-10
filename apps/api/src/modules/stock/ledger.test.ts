import { averageAfterReceipt, Cost, newId, Quantity } from "@omari/core";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { checkLedger, moveStock } from "./ledger";

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

interface Step {
  cost: bigint | null;
  quantity: bigint;
}

// Stock coming in, with a cost or without, and stock going out: sales,
// write-offs and corrections all look the same to the ledger.
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    cost: fc.option(fc.bigInt({ max: 10n ** 8n, min: 0n }), { nil: null }),
    quantity: fc.bigInt({ max: 500_000n, min: 1n }),
  }),
  fc.record({
    cost: fc.constant(null),
    quantity: fc.bigInt({ max: -1n, min: -500_000n }),
  }),
);

/** What the ledger should hold after a sequence, worked out with no database. */
function expected(steps: readonly Step[]) {
  let onHand = 0n;
  let average: bigint | null = null;
  let wentBelowZero = 0;
  for (const { cost, quantity } of steps) {
    if (quantity > 0n)
      average = averageAfterReceipt(
        {
          averageCost: average === null ? null : Cost.of(average),
          onHand: Quantity.of(onHand),
        },
        {
          cost: cost === null ? null : Cost.of(cost),
          quantity: Quantity.of(quantity),
        },
      );
    if (onHand >= 0n && onHand + quantity < 0n) wentBelowZero++;
    onHand += quantity;
  }
  return { average, onHand, wentBelowZero };
}

describe("INVARIANT (INV-4): on hand equals the sum of the movements", () => {
  it("holds, with the moving average, over a thousand random sequences", async () => {
    const shop = await shopWithOwner(app);
    const { branchId, businessId } = shop;
    const productId = newId();
    await opsDb.product.create({
      data: { businessId, id: productId, name: "Ledger" },
    });
    const sequences = fc.sample(
      fc.array(step, { maxLength: 8, minLength: 1 }),
      {
        numRuns: 1000,
        seed: 20261110,
      },
    );
    const variants = sequences.map(() => newId());
    await opsDb.variant.createMany({
      data: variants.map((id) => ({ businessId, id, productId })),
    });

    const run = async (steps: readonly Step[], variantId: string) => {
      await withTenant(businessId, async (tx) => {
        for (const { cost, quantity } of steps)
          await moveStock(tx, {
            branchId,
            businessId,
            occurredAt: new Date(),
            quantity,
            sourceId: variantId,
            sourceLineId: newId(),
            sourceType: "test",
            type: quantity > 0n ? "RECEIPT" : "ADJUSTMENT",
            unitCost: cost,
            variantId,
          });
      });
    };
    // Twenty variants at a time: each sequence is its own transaction.
    for (let at = 0; at < sequences.length; at += 20)
      await Promise.all(
        sequences
          .slice(at, at + 20)
          .map((steps, n) => run(steps, variants[at + n] ?? "")),
      );

    const [positions, sums, exceptions] = await opsDb.$transaction([
      opsDb.stockPosition.findMany({ where: { businessId } }),
      opsDb.stockMovement.groupBy({
        _sum: { quantity: true },
        by: ["variantId"],
        orderBy: { variantId: "asc" },
        where: { businessId },
      }),
      opsDb.stockException.groupBy({
        _count: true,
        by: ["variantId"],
        orderBy: { variantId: "asc" },
        where: { businessId, kind: "NEGATIVE_STOCK" },
      }),
    ]);
    const wrong = sequences.flatMap((steps, at) => {
      const variantId = variants[at];
      const want = expected(steps);
      const position = positions.find((row) => row.variantId === variantId);
      const got = {
        average: position?.averageCost ?? null,
        onHand: position?.onHand,
        sum: sums.find((row) => row.variantId === variantId)?._sum.quantity,
        wentBelowZero:
          exceptions.find((row) => row.variantId === variantId)?._count ?? 0,
      };
      return got.onHand === want.onHand &&
        got.sum === want.onHand &&
        got.average === want.average &&
        got.wentBelowZero === want.wentBelowZero
        ? []
        : [{ got, steps, want }];
    });
    expect(wrong).toEqual([]);
    expect(positions).toHaveLength(1000);
  }, 180_000);

  it("refuses the same line twice, and leaves the position as it was", async () => {
    const shop = await shopWithOwner(app);
    const { branchId, businessId } = shop;
    const [productId, variantId, lineId] = [newId(), newId(), newId()];
    await opsDb.product.create({
      data: { businessId, id: productId, name: "Once" },
    });
    await opsDb.variant.create({
      data: { businessId, id: variantId, productId },
    });
    const receive = () =>
      withTenant(businessId, (tx) =>
        moveStock(tx, {
          branchId,
          businessId,
          occurredAt: new Date(),
          quantity: 5000n,
          sourceId: lineId,
          sourceLineId: lineId,
          sourceType: "receipt",
          type: "RECEIPT",
          unitCost: 100_000n,
          variantId,
        }),
      );

    expect(await receive()).toMatchObject({
      averageCost: 100_000n,
      onHand: 5000n,
    });
    await expect(receive()).rejects.toMatchObject({ code: "P2002" });
    const position = await opsDb.stockPosition.findFirstOrThrow({
      where: { variantId },
    });
    expect(position.onHand).toBe(5000n);
  });
});

describe("the nightly check of the ledger", () => {
  it("raises a mismatch once, for a person to look at, and corrects nothing", async () => {
    const shop = await shopWithOwner(app);
    const { branchId, businessId } = shop;
    const [productId, variantId] = [newId(), newId()];
    await opsDb.product.create({
      data: { businessId, id: productId, name: "Tampered" },
    });
    await opsDb.variant.create({
      data: { businessId, id: variantId, productId },
    });
    await withTenant(businessId, (tx) =>
      moveStock(tx, {
        branchId,
        businessId,
        occurredAt: new Date(),
        quantity: 9000n,
        sourceId: variantId,
        sourceLineId: variantId,
        sourceType: "test",
        type: "OPENING",
        variantId,
      }),
    );
    const open = () =>
      opsDb.stockException.findMany({
        where: { kind: "LEDGER_MISMATCH", variantId },
      });
    // Other tests' fixtures may not balance; this position does, so far.
    await checkLedger();
    expect(await open()).toEqual([]);

    // Someone changes the position behind the ledger's back.
    await opsDb.stockPosition.updateMany({
      data: { onHand: 7000n },
      where: { variantId },
    });
    expect(await checkLedger()).toBeGreaterThan(0);
    await checkLedger();

    const raised = await open();
    expect(raised).toHaveLength(1);
    expect(raised[0]?.detail).toEqual({ movements: "9000", onHand: "7000" });
    const position = await opsDb.stockPosition.findFirstOrThrow({
      where: { variantId },
    });
    expect(position.onHand).toBe(7000n);
  }, 60_000);
});
