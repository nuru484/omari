import {
  type MovementView,
  newId,
  type ProductView,
  type ReceiptRow,
  type ReceiptView,
  type StockRow,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import {
  shopWithOwner,
  type TestMember,
  type TestShop,
} from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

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

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

/** A product sold by the piece and by the carton of 24. */
async function milo(shop: TestShop, change: object = {}) {
  const made = await shop.owner.as
    .post(`${shop.path}/products`, {
      categoryId: null,
      kind: "STOCKED",
      name: "Milo 400g",
      tracksBatches: false,
      variants: [
        {
          baseUnit: "piece",
          name: null,
          units: [
            { barcode: null, factor: "1000", name: "piece", price: "4550" },
            { barcode: null, factor: "24000", name: "carton", price: "105000" },
          ],
        },
      ],
      ...change,
    })
    .expect(201);
  const product = made.body as ProductView;
  const [piece, carton] = product.variants[0]?.units ?? [];
  return {
    carton: carton?.id ?? "",
    piece: piece?.id ?? "",
    product,
    variantId: product.variants[0]?.id ?? "",
  };
}

const line = (unitId: string, count: string, cost: null | string) => ({
  cost,
  count,
  id: newId(),
  unitId,
});
const receipt = (shop: TestShop, lines: object[], change: object = {}) => ({
  branchId: shop.branchId,
  id: newId(),
  lines,
  note: null,
  supplier: "Kwame Wholesale",
  ...change,
});
const receive = (who: TestMember, body: object) =>
  who.as.post(`${who.path}/stock/receipts`, body);
const adjustment = (
  shop: TestShop,
  variantId: string,
  change: object = {},
) => ({
  branchId: shop.branchId,
  id: newId(),
  note: null,
  quantity: "-2000",
  reason: "DAMAGE",
  variantId,
  ...change,
});
const adjust = (who: TestMember, body: object) =>
  who.as.post(`${who.path}/stock/adjustments`, body);
const stock = async (who: TestMember, shop: TestShop, query = "") =>
  (
    (
      await who.as
        .get(`${who.path}/stock?branchId=${shop.branchId}${query}`)
        .expect(200)
    ).body as { next: null | string; stock: StockRow[] }
  ).stock;
const movements = async (who: TestMember, query = "") =>
  (
    (await who.as.get(`${who.path}/stock/movements${query}`).expect(200))
      .body as { movements: MovementView[] }
  ).movements;

describe("receiving stock", () => {
  it("counts selling units into base units, moves the average, and shows each line's result", async () => {
    const shop = await shopWithOwner(app);
    const item = await milo(shop);
    const body = receipt(shop, [
      line(item.carton, "3000", "10000"),
      line(item.piece, "5000", null),
    ]);

    const first = (await receive(shop.owner, body).expect(201))
      .body as ReceiptView;

    // 3 cartons of 24 at GHS 100.00 are 72 pieces at 4.16667; 5 more with
    // no cost leave the average alone.
    expect(first).toMatchObject({ by: "Adwoa", supplier: "Kwame Wholesale" });
    expect(
      first.lines.map((row) => [
        row.unit,
        row.count,
        row.baseQuantity,
        row.onHand,
        row.averageCost,
      ]),
    ).toEqual([
      ["carton", "3000", "72000", "72000", "416667"],
      ["piece", "5000", "5000", "77000", "416667"],
    ]);

    // 10 more at GHS 6.00: (77 x 4.16667 + 10 x 6) / 87 = 4.37740.
    const second = (
      await receive(
        shop.owner,
        receipt(shop, [line(item.piece, "10000", "600")]),
      ).expect(201)
    ).body as ReceiptView;
    expect(second.lines[0]).toMatchObject({
      averageCost: "437740",
      onHand: "87000",
    });

    expect(await stock(shop.owner, shop)).toEqual([
      {
        averageCost: "437740",
        baseUnit: "piece",
        low: false,
        onHand: "87000",
        product: "Milo 400g",
        productId: item.product.id,
        reorderAt: null,
        // 87 pieces at 4.37740: GHS 380.83.
        value: "38083",
        variant: null,
        variantId: item.variantId,
      },
    ]);
    const ledger = await movements(shop.owner, `?variantId=${item.variantId}`);
    expect(
      ledger.map((row) => [
        row.type,
        row.quantity,
        row.sourceType,
        row.unitCost,
      ]),
    ).toEqual([
      ["RECEIPT", "10000", "receipt", "600000"],
      ["RECEIPT", "5000", "receipt", null],
      ["RECEIPT", "72000", "receipt", "416667"],
    ]);
    expect(ledger[2]?.sourceId).toBe(first.id);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "stock.received", resourceId: first.id },
    });
    expect(audit.after).toMatchObject({ lines: 2, value: "30000" });
  });

  it("keeps a receipt sent twice once, and answers the same", async () => {
    const shop = await shopWithOwner(app);
    const item = await milo(shop);
    const body = receipt(shop, [line(item.piece, "4000", "400")]);

    const first = (await receive(shop.owner, body).expect(201))
      .body as ReceiptView;
    const again = (await receive(shop.owner, body).expect(201))
      .body as ReceiptView;

    expect(again).toEqual(first);
    expect((await stock(shop.owner, shop))[0]?.onHand).toBe("4000");
    expect(
      await opsDb.stockMovement.count({ where: { variantId: item.variantId } }),
    ).toBe(1);

    const listed = (
      (await shop.owner.as.get(`${shop.path}/stock/receipts`).expect(200))
        .body as { receipts: ReceiptRow[] }
    ).receipts;
    expect(listed).toMatchObject([
      { by: "Adwoa", id: first.id, lines: 1, supplier: "Kwame Wholesale" },
    ]);
    expect(
      (
        await shop.owner.as
          .get(`${shop.path}/stock/receipts/${first.id}`)
          .expect(200)
      ).body,
    ).toEqual(first);
  });

  it("is for whoever receives stock, in the branches they work in, and shows cost only to who may see it", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      (
        await shop.owner.as
          .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Two" })
          .expect(201)
      ).body as { id: string }
    ).id;
    const keeper = await shop.join("STOCK_KEEPER", { branchIds: [second] });
    const cashier = await shop.join("CASHIER");
    const other = await shopWithOwner(app);
    const item = await milo(shop);
    const lines = [line(item.piece, "6000", "400")];

    expect(code(await receive(cashier, receipt(shop, lines)).expect(403))).toBe(
      "FORBIDDEN",
    );
    expect(code(await receive(keeper, receipt(shop, lines)).expect(403))).toBe(
      "FORBIDDEN",
    );
    await receive(other.owner, receipt(shop, lines)).expect(400);
    await other.owner.as
      .post(`${shop.path}/stock/receipts`, receipt(shop, lines))
      .expect(404);

    // A Stock keeper receives where they work, and is not shown the average.
    const mine = (
      await receive(keeper, receipt(shop, lines, { branchId: second })).expect(
        201,
      )
    ).body as ReceiptView;
    expect(mine.lines[0]).toMatchObject({ cost: "400", onHand: "6000" });
    expect(mine.lines[0]).not.toHaveProperty("averageCost");
    const seen = (
      (await keeper.as.get(`${shop.path}/stock?branchId=${second}`).expect(200))
        .body as { stock: StockRow[] }
    ).stock[0];
    expect(seen).toMatchObject({ onHand: "6000" });
    expect(seen).not.toHaveProperty("averageCost");
    expect(seen).not.toHaveProperty("value");
    expect(JSON.stringify(await movements(keeper))).not.toContain("unitCost");
    // And reads only their own branch.
    expect(
      code(
        await keeper.as
          .get(`${shop.path}/stock?branchId=${shop.branchId}`)
          .expect(403),
      ),
    ).toBe("FORBIDDEN");
    expect(await stock(other.owner, other)).toEqual([]);
  });

  it("refuses a line that is not counted stock in use", async () => {
    const shop = await shopWithOwner(app);
    const item = await milo(shop);
    const service = await milo(shop, { kind: "UNTRACKED", name: "Delivery" });
    const gone = await milo(shop, { name: "Old stock" });
    await shop.owner.as
      .post(`${shop.path}/products/${gone.product.id}/archive`)
      .expect(200);

    for (const lines of [
      [line(service.piece, "1000", null)],
      [line(gone.piece, "1000", null)],
      [line(newId(), "1000", null)],
      [line(item.piece, "0", null)],
      [],
    ])
      await receive(shop.owner, receipt(shop, lines)).expect(400);
    await receive(
      shop.owner,
      receipt(shop, [line(item.piece, "1000", null)], { branchId: newId() }),
    ).expect(400);
    expect((await stock(shop.owner, shop)).map((row) => row.onHand)).toEqual([
      "0",
    ]);
  });
});

describe("adjusting stock", () => {
  it("changes stock with a reason, once, and raises an exception when it goes below zero", async () => {
    const shop = await shopWithOwner(app);
    const item = await milo(shop);
    await receive(
      shop.owner,
      receipt(shop, [line(item.piece, "5000", "400")]),
    ).expect(201);
    const body = adjustment(shop, item.variantId);

    expect((await adjust(shop.owner, body).expect(201)).body).toEqual({
      onHand: "3000",
    });
    expect((await adjust(shop.owner, body).expect(201)).body).toEqual({
      onHand: "3000",
    });
    const row = (await stock(shop.owner, shop))[0];
    // Taking stock out leaves the average cost where it was.
    expect(row).toMatchObject({ averageCost: "400000", onHand: "3000" });
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "stock.adjusted", businessId: shop.businessId },
    });
    expect(audit).toMatchObject({
      after: { onHand: "3000", reason: "DAMAGE" },
      before: { onHand: "5000" },
    });

    await adjust(
      shop.owner,
      adjustment(shop, item.variantId, {
        note: "Counted again after the flood",
        quantity: "-4000",
        reason: "OTHER",
      }),
    ).expect(201);
    expect((await stock(shop.owner, shop))[0]?.onHand).toBe("-1000");
    const raised = await opsDb.stockException.findMany({
      where: { variantId: item.variantId },
    });
    expect(raised).toMatchObject([
      { kind: "NEGATIVE_STOCK", resolvedAt: null },
    ]);
    expect(
      (await movements(shop.owner, "?type=ADJUSTMENT")).map(
        (move) => move.quantity,
      ),
    ).toEqual(["-4000", "-2000"]);
  });

  it("is for managers in their branches, and needs a real change and a reason", async () => {
    const shop = await shopWithOwner(app);
    const keeper = await shop.join("STOCK_KEEPER");
    const cashier = await shop.join("CASHIER");
    const manager = await shop.join("MANAGER");
    const other = await shopWithOwner(app);
    const item = await milo(shop);
    const service = await milo(shop, { kind: "UNTRACKED", name: "Delivery" });
    const body = () => adjustment(shop, item.variantId);

    for (const who of [keeper, cashier])
      expect(code(await adjust(who, body()).expect(403))).toBe("FORBIDDEN");
    await other.owner.as
      .post(`${shop.path}/stock/adjustments`, body())
      .expect(404);
    await adjust(shop.owner, { ...body(), quantity: "0" }).expect(400);
    await adjust(shop.owner, { ...body(), reason: "OTHER" }).expect(400);
    await adjust(shop.owner, { ...body(), reason: "GIFT" }).expect(400);
    await adjust(shop.owner, adjustment(shop, service.variantId)).expect(400);
    expect((await stock(shop.owner, shop))[0]?.onHand).toBe("0");

    await adjust(manager, {
      ...body(),
      quantity: "7000",
      reason: "CORRECTION",
    }).expect(201);
    expect((await stock(shop.owner, shop))[0]?.onHand).toBe("7000");
  });
});

describe("the reorder level", () => {
  it("marks what is low, lists it alone, and says so when stock falls to it", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const item = await milo(shop);
    const sugar = await milo(shop, { name: "Sugar" });
    await receive(
      shop.owner,
      receipt(shop, [
        line(item.piece, "10000", null),
        line(sugar.piece, "10000", null),
      ]),
    ).expect(201);
    const at = `${shop.path}/stock/${item.variantId}/threshold`;
    const level = (reorderAt: null | string) => ({
      branchId: shop.branchId,
      reorderAt,
    });

    expect(code(await cashier.as.put(at, level("6000")).expect(403))).toBe(
      "FORBIDDEN",
    );
    await shop.owner.as.put(at, level("-1")).expect(400);
    expect(
      (await shop.owner.as.put(at, level("6000")).expect(200)).body,
    ).toEqual({ reorderAt: "6000" });
    expect(await stock(shop.owner, shop, "&low=1")).toEqual([]);

    // Five go: ten down to five, which is under six.
    await adjust(
      shop.owner,
      adjustment(shop, item.variantId, { quantity: "-5000" }),
    ).expect(201);
    const low = await stock(cashier, shop, "&low=1");
    expect(low.map((row) => [row.product, row.onHand, row.low])).toEqual([
      ["Milo 400g", "5000", true],
    ]);
    expect(
      await opsDb.outboxEvent.count({
        where: { aggregateId: item.variantId, type: "stock.below_threshold" },
      }),
    ).toBe(1);
    // Already low: going lower says nothing new.
    await adjust(
      shop.owner,
      adjustment(shop, item.variantId, { quantity: "-1000" }),
    ).expect(201);
    expect(
      await opsDb.outboxEvent.count({
        where: { aggregateId: item.variantId, type: "stock.below_threshold" },
      }),
    ).toBe(1);

    await shop.owner.as.put(at, level(null)).expect(200);
    expect(await stock(shop.owner, shop, "&low=1")).toEqual([]);
    expect(
      (await stock(shop.owner, shop)).map((row) => [row.product, row.low]),
    ).toEqual([
      ["Milo 400g", false],
      ["Sugar", false],
    ]);
  });
});

describe("reading stock", () => {
  it("lists what is counted and in use by name, found by name or barcode, branch by branch", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      (
        await shop.owner.as
          .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Two" })
          .expect(201)
      ).body as { id: string }
    ).id;
    const item = await milo(shop);
    await milo(shop, { name: "Sugar" });
    await milo(shop, { kind: "UNTRACKED", name: "Delivery" });
    await receive(
      shop.owner,
      receipt(shop, [line(item.piece, "4000", "400")]),
    ).expect(201);
    await receive(
      shop.owner,
      receipt(shop, [line(item.piece, "9000", "500")], { branchId: second }),
    ).expect(201);

    expect(
      (await stock(shop.owner, shop)).map((row) => [row.product, row.onHand]),
    ).toEqual([
      ["Milo 400g", "4000"],
      ["Sugar", "0"],
    ]);
    expect(
      (await stock(shop.owner, shop, "&search=sug")).map((row) => row.product),
    ).toEqual(["Sugar"]);
    await shop.owner.as.get(`${shop.path}/stock`).expect(400);

    const positions = (
      (
        await shop.owner.as
          .get(`${shop.path}/stock/${item.variantId}`)
          .expect(200)
      ).body as { positions: ({ branchId: string } & StockRow)[] }
    ).positions;
    expect(
      positions
        .map((row) => [row.branchId, row.onHand, row.averageCost])
        .sort(),
    ).toEqual(
      [
        [shop.branchId, "4000", "400000"],
        [second, "9000", "500000"],
      ].sort(),
    );
    expect(
      (await movements(shop.owner, `?branchId=${second}`)).map(
        (move) => move.quantity,
      ),
    ).toEqual(["9000"]);
    await shop.owner.as.get(`${shop.path}/stock/${newId()}`).expect(404);
  });
});
