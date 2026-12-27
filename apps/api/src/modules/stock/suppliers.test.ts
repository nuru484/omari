import {
  newId,
  type PriceChangeView,
  type ReceiptRow,
  type ReceiptView,
  type RestockRow,
  type SupplierRow,
  type SupplierView,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner, type TestMember } from "../../../test/shop";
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

/** A shop selling Milo by the piece at GHS 45.00, and by the carton of 24. */
async function shopWithMilo() {
  const shop = await shopWithOwner(app);
  const product = (
    await shop.owner.as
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
              { barcode: null, factor: "1000", name: "piece", price: "4500" },
              {
                barcode: null,
                factor: "24000",
                name: "carton",
                price: "105000",
              },
            ],
          },
        ],
      })
      .expect(201)
  ).body as {
    id: string;
    variants: { units: { id: string; name: string }[] }[];
  };
  const unit = (name: string) =>
    product.variants[0]?.units.find((one) => one.name === name)?.id ?? "";
  return {
    ...shop,
    carton: unit("carton"),
    piece: unit("piece"),
    productId: product.id,
  };
}
type Shop = Awaited<ReturnType<typeof shopWithMilo>>;

const supplier = (name = "Kwame Wholesale") => ({
  contact: "Kwame",
  id: newId(),
  location: "Makola, Accra",
  name,
  note: null,
  phone: "+233 0241234567",
});
const delivery = (shop: Shop, change: object = {}, line: object = {}) => ({
  branchId: shop.branchId,
  id: newId(),
  lines: [
    { cost: "84000", count: "2000", id: newId(), unitId: shop.carton, ...line },
  ],
  note: null,
  ...change,
});
const receive = (who: TestMember, body: object) =>
  who.as.post(`${who.path}/stock/receipts`, body);
const prices = async (shop: Shop, search = "Milo") =>
  (
    (
      await shop.owner.as
        .get(
          `${shop.path}/stock/restock?branchId=${shop.branchId}&search=${search}`,
        )
        .expect(200)
    ).body as { items: RestockRow[] }
  ).items;

describe("suppliers", () => {
  it("are kept once a name, and show what they brought and what it cost", async () => {
    const shop = await shopWithMilo();
    const keeper = await shop.join("STOCK_KEEPER");
    const kwame = supplier();
    const added = (
      await keeper.as.post(`${shop.path}/suppliers`, kwame).expect(201)
    ).body as SupplierView;
    expect(added).toMatchObject({ deliveries: 0, phone: "+233241234567" });
    // What things cost is not a stock keeper's to see.
    expect(added.spent).toBeUndefined();
    await keeper.as.post(`${shop.path}/suppliers`, kwame).expect(201);
    expect(
      code(
        await keeper.as
          .post(`${shop.path}/suppliers`, supplier("KWAME wholesale"))
          .expect(409),
      ),
    ).toBe("SUPPLIER_EXISTS");

    const saved = (
      await receive(
        keeper,
        delivery(shop, {
          paid: "100000",
          paidBy: "MOMO",
          receivedOn: "2026-12-20",
          reference: " INV-884 ",
          supplierId: kwame.id,
        }),
      ).expect(201)
    ).body as ReceiptView;
    expect(saved).toMatchObject({
      paid: "100000",
      paidBy: "MOMO",
      receivedOn: "2026-12-20",
      reference: "INV-884",
      supplier: "Kwame Wholesale",
      supplierId: kwame.id,
    });
    // Whoever recorded it sees what was paid; another without cost does not.
    const colleague = await shop.join("CASHIER");
    const seen = (
      await colleague.as
        .get(`${shop.path}/stock/receipts/${saved.id}`)
        .expect(200)
    ).body as ReceiptView;
    expect(seen.reference).toBe("INV-884");
    expect(seen).not.toHaveProperty("paid");
    expect(seen).not.toHaveProperty("paidBy");
    expect(
      (
        await shop.owner.as
          .get(`${shop.path}/suppliers/${kwame.id}`)
          .expect(200)
      ).body,
    ).toMatchObject({ deliveries: 1, lastOn: "2026-12-20", spent: "168000" });
    const theirs = (
      await shop.owner.as
        .get(`${shop.path}/stock/receipts?supplierId=${kwame.id}`)
        .expect(200)
    ).body as { receipts: ReceiptRow[] };
    expect(theirs.receipts).toMatchObject([
      { reference: "INV-884", total: "168000" },
    ]);
  });

  it("are made from the name an older app types, and found again by it", async () => {
    const shop = await shopWithMilo();
    for (const name of ["Ama Stores", "ama stores"])
      await receive(shop.owner, delivery(shop, { supplier: name })).expect(201);
    const { suppliers } = (
      await shop.owner.as.get(`${shop.path}/suppliers`).expect(200)
    ).body as { suppliers: SupplierRow[] };
    expect(suppliers).toMatchObject([{ deliveries: 2, name: "Ama Stores" }]);
  });

  it("belong to one business, and are not a cashier's to change", async () => {
    const shop = await shopWithMilo();
    const other = await shopWithMilo();
    const theirs = supplier();
    await other.owner.as.post(`${other.path}/suppliers`, theirs).expect(201);
    await shop.owner.as.get(`${shop.path}/suppliers/${theirs.id}`).expect(404);
    await shop.owner.as.get(`${other.path}/suppliers`).expect(404);
    expect(
      code(
        await receive(
          shop.owner,
          delivery(shop, { supplierId: theirs.id }),
        ).expect(404),
      ),
    ).toBe("NOT_FOUND");
    const cashier = await shop.join("CASHIER");
    await cashier.as.post(`${shop.path}/suppliers`, supplier()).expect(403);
  });

  it("refuses a delivery dated after today", async () => {
    const shop = await shopWithMilo();
    await receive(
      shop.owner,
      delivery(shop, { receivedOn: "2099-01-01" }),
    ).expect(400);
  });
});

describe("a selling price changed as goods come in", () => {
  it("goes with the delivery, and joins the price history", async () => {
    const shop = await shopWithMilo();
    expect(await prices(shop)).toMatchObject([
      { lastCost: null, price: "4500", unit: "piece" },
      { price: "105000", unit: "carton" },
    ]);
    await receive(shop.owner, delivery(shop, {}, { price: "110000" })).expect(
      201,
    );
    // GHS 840.00 a carton of 24 is GHS 35.00 a piece.
    expect(await prices(shop)).toMatchObject([
      { lastCost: "3500", price: "4500", unit: "piece" },
      { lastCost: "84000", price: "110000", unit: "carton" },
    ]);
    const history = (
      await shop.owner.as
        .get(`${shop.path}/products/${shop.productId}/prices`)
        .expect(200)
    ).body as { changes: PriceChangeView[] };
    expect(history.changes[0]).toMatchObject({
      branchId: null,
      price: "110000",
      unit: "carton",
    });
  });

  it("changes a branch's own price where it has one", async () => {
    const shop = await shopWithMilo();
    await shop.owner.as
      .put(
        `${shop.path}/selling-units/${shop.carton}/branch-prices/${shop.branchId}`,
        { price: "100000" },
      )
      .expect(200);
    await receive(shop.owner, delivery(shop, {}, { price: "112000" })).expect(
      201,
    );
    const unit = await opsDb.sellingUnit.findFirstOrThrow({
      include: { branchPrices: true },
      where: { id: shop.carton },
    });
    expect(unit.price).toBe(105_000n);
    expect(unit.branchPrices).toMatchObject([{ price: 112_000n }]);
  });

  it("is refused to who may not price, and then nothing is received", async () => {
    const shop = await shopWithMilo();
    const keeper = await shop.join("STOCK_KEEPER");
    await receive(keeper, delivery(shop, {}, { price: "110000" })).expect(403);
    expect(
      await opsDb.stockReceipt.count({
        where: { businessId: shop.businessId },
      }),
    ).toBe(0);
    await receive(keeper, delivery(shop)).expect(201);
  });
});
