import { newId, type TransferRow, type TransferView } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, signedUp } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Stock between branches (design 7.7, build plan 5.2): sent stock is in
 * neither branch until it is confirmed, it arrives at the cost and in the
 * batches it left with, what arrived different is an adjustment with its
 * reason, and a manager can call a transfer back before it arrives.
 */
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

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const at = (shop: { businessId: string }, rest = "") =>
  `/businesses/${shop.businessId}/stock${rest}`;
const day = (offset: number) =>
  new Date(Date.now() + offset * 24 * 3_600_000).toISOString().slice(0, 10);

/** A shop with a second branch, and 20 pieces at the first at GHS 3.00 each. */
async function twoBranches(tracked = false) {
  const shop = await createDemoShop(opsDb);
  const second = newId();
  await opsDb.branch.create({
    data: { businessId: shop.businessId, id: second, name: "Kejetia" },
  });
  if (tracked) {
    const variant = await opsDb.variant.findFirstOrThrow({
      where: { id: shop.variantId },
    });
    await opsDb.product.update({
      data: { tracksBatches: true },
      where: {
        businessId_id: { businessId: shop.businessId, id: variant.productId },
      },
    });
  }
  // The demo shop opens with 20 pieces at no known cost: swap them for 20 bought at GHS 3.00.
  await ownerOf(shop)
    .post(at(shop, "/adjustments"), {
      branchId: shop.branchId,
      id: newId(),
      note: null,
      quantity: "-20000",
      reason: "CORRECTION",
      variantId: shop.variantId,
    })
    .expect(201);
  return { ...shop, second };
}
type Shop = Awaited<ReturnType<typeof twoBranches>>;

const receive = (
  shop: Shop,
  pieces: number,
  batch?: { expiresOn: null | string; number: string },
) =>
  ownerOf(shop)
    .post(at(shop, "/receipts"), {
      branchId: shop.branchId,
      id: newId(),
      lines: [
        {
          ...(batch ? { batch } : {}),
          cost: "300",
          count: String(pieces * 1000),
          id: newId(),
          unitId: shop.variantId,
        },
      ],
      note: null,
      supplier: null,
    })
    .expect(201);

const transfer = (
  shop: Shop,
  pieces: number,
  change: { batchId?: string; id?: string; lineId?: string } = {},
) => ({
  fromBranchId: shop.branchId,
  id: change.id ?? newId(),
  lines: [
    {
      ...(change.batchId ? { batchId: change.batchId } : {}),
      count: String(pieces * 1000),
      id: change.lineId ?? newId(),
      unitId: shop.variantId,
    },
  ],
  note: null,
  toBranchId: shop.second,
});

const held = (shop: Shop, branchId: string) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findUnique({
      where: {
        businessId_branchId_variantId: {
          branchId,
          businessId: shop.businessId,
          variantId: shop.variantId,
        },
      },
    });
    const batches = await tx.stockBatchPosition.findMany({
      include: { batch: { select: { number: true } } },
      where: { branchId, variantId: shop.variantId },
    });
    return {
      averageCost: position?.averageCost ?? null,
      batches: Object.fromEntries(
        batches.map((one) => [one.batch.number, one.onHand]),
      ),
      onHand: position?.onHand ?? 0n,
    };
  });
const movementsOf = (shop: Shop, sourceId: string) =>
  withTenant(shop.businessId, async (tx) =>
    (await tx.stockMovement.findMany({ where: { sourceId } }))
      .map(
        (one) =>
          `${one.type} ${String(one.quantity)} ${one.branchId === shop.branchId ? "first" : "second"}`,
      )
      .sort(),
  );

describe("sending stock to another branch", () => {
  it("is in neither branch until it is confirmed, then arrives at the cost it left at", async () => {
    const shop = await twoBranches();
    await receive(shop, 20);
    const input = transfer(shop, 8);
    const sent = await ownerOf(shop)
      .post(at(shop, "/transfers"), input)
      .expect(201);
    const view = sent.body as TransferView;
    expect(view).toMatchObject({
      closedAt: null,
      from: { id: shop.branchId },
      lines: [
        {
          baseQuantity: "8000",
          batch: null,
          count: "8000",
          received: null,
          variantId: shop.variantId,
        },
      ],
      status: "SENT",
      to: { id: shop.second, name: "Kejetia" },
    });
    expect(view.number).toMatch(/^T-\d{6}$/);
    // On its way: out of the first branch, not yet in the second.
    expect((await held(shop, shop.branchId)).onHand).toBe(12_000n);
    expect((await held(shop, shop.second)).onHand).toBe(0n);
    // Sent again, it is the same transfer.
    await ownerOf(shop).post(at(shop, "/transfers"), input).expect(201);
    expect((await held(shop, shop.branchId)).onHand).toBe(12_000n);

    const listed = async (query: string) =>
      (
        (
          await ownerOf(shop)
            .get(at(shop, `/transfers${query}`))
            .expect(200)
        ).body as { transfers: TransferRow[] }
      ).transfers;
    for (const branchId of [shop.branchId, shop.second])
      expect(await listed(`?branchId=${branchId}&status=SENT`)).toMatchObject([
        { id: input.id, lines: 1, status: "SENT" },
      ]);
    expect(await listed("?status=RECEIVED")).toEqual([]);

    const done = await ownerOf(shop)
      .post(at(shop, `/transfers/${input.id}/receive`), {})
      .expect(200);
    expect(done.body).toMatchObject({
      lines: [{ reason: null, received: "8000" }],
      status: "RECEIVED",
    });
    expect((done.body as TransferView).closedAt).not.toBeNull();
    expect(await held(shop, shop.second)).toMatchObject({
      averageCost: 300_000n,
      onHand: 8000n,
    });
    // Confirmed again, nothing arrives twice.
    await ownerOf(shop)
      .post(at(shop, `/transfers/${input.id}/receive`), {})
      .expect(200);
    expect((await held(shop, shop.second)).onHand).toBe(8000n);
    expect(await movementsOf(shop, input.id)).toEqual([
      "TRANSFER_IN 8000 second",
      "TRANSFER_OUT -8000 first",
    ]);
    const audit = await opsDb.auditEvent.findMany({
      select: { action: true },
      where: { businessId: shop.businessId, resourceId: input.id },
    });
    expect(audit.map((one) => one.action).sort()).toEqual([
      "stock.transfer_received",
      "stock.transfer_sent",
    ]);
  });

  it("carries the batch with it", async () => {
    const shop = await twoBranches(true);
    await receive(shop, 10, { expiresOn: day(60), number: "LOT-7" });
    await receive(shop, 6, { expiresOn: null, number: "KEEPS" });
    const lot = await withTenant(shop.businessId, (tx) =>
      tx.batch.findFirstOrThrow({ where: { number: "LOT-7" } }),
    );
    const input = transfer(shop, 4, { batchId: lot.id });
    await ownerOf(shop).post(at(shop, "/transfers"), input).expect(201);
    expect(await held(shop, shop.branchId)).toMatchObject({
      batches: { KEEPS: 6000n, "LOT-7": 6000n },
      onHand: 12_000n,
    });
    const done = await ownerOf(shop)
      .post(at(shop, `/transfers/${input.id}/receive`), {})
      .expect(200);
    expect((done.body as TransferView).lines[0]?.batch).toMatchObject({
      expiresOn: day(60),
      number: "LOT-7",
    });
    expect(await held(shop, shop.second)).toMatchObject({
      batches: { "LOT-7": 4000n },
      onHand: 4000n,
    });
    // No more than the batch holds, and no batch of something else.
    expect(
      (
        await ownerOf(shop).post(
          at(shop, "/transfers"),
          transfer(shop, 7, { batchId: lot.id }),
        )
      ).status,
    ).toBe(409);
    await ownerOf(shop)
      .post(at(shop, "/transfers"), transfer(shop, 1, { batchId: newId() }))
      .expect(400);
    // With no batch named, only stock that has none can go: there is none here.
    expect(
      (await ownerOf(shop).post(at(shop, "/transfers"), transfer(shop, 1)))
        .status,
    ).toBe(409);
  });

  it("refuses what the branch does not have, the same branch, and a branch that is closed", async () => {
    const shop = await twoBranches();
    await receive(shop, 5);
    const post = (body: object) =>
      ownerOf(shop).post(at(shop, "/transfers"), body);
    const short = await post(transfer(shop, 6));
    expect([short.status, (short.body as { code: string }).code]).toEqual([
      409,
      "INSUFFICIENT_STOCK",
    ]);
    await post({ ...transfer(shop, 1), toBranchId: shop.branchId }).expect(400);
    await post({ ...transfer(shop, 1), toBranchId: newId() }).expect(400);
    await post({ ...transfer(shop, 1), lines: [] }).expect(400);
    await post(transfer(shop, 1, { batchId: newId() })).expect(400);
    expect((await held(shop, shop.branchId)).onHand).toBe(5000n);
    expect(
      await withTenant(shop.businessId, (tx) => tx.stockTransfer.count()),
    ).toBe(0);
  });
});

describe("what arrived", () => {
  it("is taken as found, with the difference adjusted at the destination for a reason", async () => {
    const shop = await twoBranches();
    await receive(shop, 20);
    const input = transfer(shop, 10);
    const lineId = input.lines[0]?.id ?? "";
    await ownerOf(shop).post(at(shop, "/transfers"), input).expect(201);
    const confirm = (lines: object[]) =>
      ownerOf(shop).post(at(shop, `/transfers/${input.id}/receive`), { lines });
    // A difference needs its reason, and a line must be this transfer's.
    await confirm([{ count: "8000", id: lineId }]).expect(400);
    await confirm([{ count: "8000", id: newId(), reason: "DAMAGE" }]).expect(
      400,
    );
    await confirm([{ count: "-1", id: lineId, reason: "DAMAGE" }]).expect(400);
    expect((await held(shop, shop.second)).onHand).toBe(0n);

    const done = await confirm([
      { count: "8000", id: lineId, reason: "DAMAGE" },
    ]).expect(200);
    expect(done.body).toMatchObject({
      lines: [{ baseQuantity: "10000", reason: "DAMAGE", received: "8000" }],
      status: "RECEIVED",
    });
    expect((await held(shop, shop.second)).onHand).toBe(8000n);
    expect((await held(shop, shop.branchId)).onHand).toBe(10_000n);
    expect(await movementsOf(shop, input.id)).toEqual([
      "ADJUSTMENT -2000 second",
      "TRANSFER_IN 10000 second",
      "TRANSFER_OUT -10000 first",
    ]);
  });
});

describe("calling a transfer back", () => {
  it("puts the stock back at the source, once, and only before it has arrived", async () => {
    const shop = await twoBranches(true);
    await receive(shop, 10, { expiresOn: day(60), number: "LOT-7" });
    const lot = await withTenant(shop.businessId, (tx) =>
      tx.batch.findFirstOrThrow({ where: { number: "LOT-7" } }),
    );
    const input = transfer(shop, 4, { batchId: lot.id });
    await ownerOf(shop).post(at(shop, "/transfers"), input).expect(201);
    const cancel = (
      id: string,
      body: object = { reason: "Sent the wrong carton" },
    ) => ownerOf(shop).post(at(shop, `/transfers/${id}/cancel`), body);
    await cancel(input.id, {}).expect(400);
    const back = await cancel(input.id).expect(200);
    expect(back.body).toMatchObject({
      cancelReason: "Sent the wrong carton",
      status: "CANCELLED",
    });
    await cancel(input.id).expect(200);
    expect(await held(shop, shop.branchId)).toMatchObject({
      batches: { "LOT-7": 10_000n },
      onHand: 10_000n,
    });
    // Called back, it can no longer arrive.
    expect(
      (await ownerOf(shop).post(at(shop, `/transfers/${input.id}/receive`), {}))
        .status,
    ).toBe(409);
    expect((await held(shop, shop.second)).onHand).toBe(0n);

    // One that has arrived stays arrived.
    const arrived = transfer(shop, 2, { batchId: lot.id });
    await ownerOf(shop).post(at(shop, "/transfers"), arrived).expect(201);
    await ownerOf(shop)
      .post(at(shop, `/transfers/${arrived.id}/receive`), {})
      .expect(200);
    expect((await cancel(arrived.id)).status).toBe(409);
    expect((await held(shop, shop.second)).onHand).toBe(2000n);
  });

  it("stops a branch closing while stock is on its way to it", async () => {
    const shop = await twoBranches();
    await receive(shop, 5);
    const input = transfer(shop, 5);
    await ownerOf(shop).post(at(shop, "/transfers"), input).expect(201);
    const close = () =>
      ownerOf(shop).post(
        `/businesses/${shop.businessId}/branches/${shop.second}/close`,
      );
    const refused = await close();
    expect([refused.status, (refused.body as { code: string }).code]).toEqual([
      409,
      "BRANCH_IN_USE",
    ]);
    await ownerOf(shop)
      .post(at(shop, `/transfers/${input.id}/cancel`), {
        reason: "Branch is closing",
      })
      .expect(200);
    await close().expect(200);
  });
});

describe("who may move stock between branches", () => {
  /** Someone else at the shop: everywhere, or only at the branches named. */
  async function colleague(
    shop: Shop,
    role: "CASHIER" | "MANAGER" | "STOCK_KEEPER",
    branchIds?: string[],
  ) {
    const person = await signedUp(app);
    const id = newId();
    await opsDb.membership.create({
      data: {
        allBranches: branchIds === undefined,
        businessId: shop.businessId,
        id,
        name: role,
        personId: person.personId,
        role,
      },
    });
    if (branchIds)
      await ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
        await tx.membershipBranch.createMany({
          data: branchIds.map((branchId) => ({
            branchId,
            businessId: shop.businessId,
            membershipId: id,
          })),
        });
      });
    return person;
  }

  it("lets a stock keeper send and confirm at their own branch, and only a manager call back", async () => {
    const shop = await twoBranches();
    await receive(shop, 10);
    const cashier = await colleague(shop, "CASHIER");
    expect(
      (await cashier.as.post(at(shop, "/transfers"), transfer(shop, 1))).status,
    ).toBe(403);
    const sender = await colleague(shop, "STOCK_KEEPER", [shop.branchId]);
    const receiver = await colleague(shop, "STOCK_KEEPER", [shop.second]);
    // Not from a branch they do not work at.
    expect(
      (
        await receiver.as.post(at(shop, "/transfers"), {
          ...transfer(shop, 1),
        })
      ).status,
    ).toBe(403);
    const input = transfer(shop, 3);
    await sender.as.post(at(shop, "/transfers"), input).expect(201);
    // The sender cannot confirm its arrival somewhere else, nor call it back.
    expect(
      (await sender.as.post(at(shop, `/transfers/${input.id}/receive`), {}))
        .status,
    ).toBe(403);
    expect(
      (
        await sender.as.post(at(shop, `/transfers/${input.id}/cancel`), {
          reason: "Changed my mind",
        })
      ).status,
    ).toBe(403);
    // Both see it; someone at neither branch does not.
    await receiver.as.get(at(shop, `/transfers/${input.id}`)).expect(200);
    const third = newId();
    await opsDb.branch.create({
      data: { businessId: shop.businessId, id: third, name: "Suame" },
    });
    const elsewhere = await colleague(shop, "MANAGER", [third]);
    expect(
      (await elsewhere.as.get(at(shop, `/transfers/${input.id}`))).status,
    ).toBe(404);
    expect(
      (
        (await elsewhere.as.get(at(shop, "/transfers")).expect(200)).body as {
          transfers: TransferRow[];
        }
      ).transfers,
    ).toEqual([]);
    await receiver.as
      .post(at(shop, `/transfers/${input.id}/receive`), {})
      .expect(200);
    expect((await held(shop, shop.second)).onHand).toBe(3000n);
    // Another business's transfer is nobody's here.
    const other = ownerOf(await createDemoShop(opsDb));
    expect((await other.get(at(shop, `/transfers/${input.id}`))).status).toBe(
      404,
    );
  });
});
