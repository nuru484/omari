import {
  newId,
  type ProductView,
  type RecipeRow,
  type RecipeView,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, signedUp } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Recipes (design 7.7, build plan 5.4): a made-to-order item holds no
 * stock; selling it uses up the ingredients of the recipe in force, costs
 * the line at their sum, and keeps that version on the line. A shortfall
 * flags and never blocks (A11, S17).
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

type Api = ReturnType<typeof caller>;
const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const at = (shop: { businessId: string }, rest: string) =>
  `/businesses/${shop.businessId}${rest}`;

/** A product with one variant sold one way. */
async function product(
  shop: DemoShop,
  kind: "RECIPE" | "STOCKED" | "UNTRACKED",
  name: string,
  baseUnit = "piece",
  price = "6000",
) {
  const made = (
    await ownerOf(shop)
      .post(at(shop, "/products"), {
        categoryId: null,
        kind,
        name: `${name} ${newId().slice(-6)}`,
        tracksBatches: false,
        variants: [
          {
            baseUnit,
            name: null,
            units: [{ barcode: null, factor: "1000", name: baseUnit, price }],
          },
        ],
      })
      .expect(201)
  ).body as ProductView;
  const [variant] = made.variants;
  return {
    name: made.name,
    productId: made.id,
    unitId: variant?.units[0]?.id ?? "",
    variantId: variant?.id ?? "",
  };
}
type Item = Awaited<ReturnType<typeof product>>;

/** Stock in: `count` thousandths of the unit, at `cost` pesewas each. */
const receive = (
  shop: DemoShop,
  item: Item,
  count: string,
  cost: string,
  batch?: { expiresOn: null | string; number: string },
) =>
  ownerOf(shop)
    .post(at(shop, "/stock/receipts"), {
      branchId: shop.branchId,
      id: newId(),
      lines: [
        {
          ...(batch ? { batch } : {}),
          cost,
          count,
          id: newId(),
          unitId: item.unitId,
        },
      ],
      note: null,
      supplier: null,
    })
    .expect(201);

const recipe = (
  shop: DemoShop,
  dish: Item,
  components: [Item, string][],
  as: Api = ownerOf(shop),
) =>
  as.put(at(shop, `/recipes/${dish.variantId}`), {
    components: components.map(([item, quantity]) => ({
      quantity,
      variantId: item.variantId,
    })),
  });
const readRecipe = async (shop: DemoShop, dish: Item, as = ownerOf(shop)) =>
  (await as.get(at(shop, `/recipes/${dish.variantId}`)).expect(200))
    .body as RecipeView;

let seq = 0;
/** A cash sale of `count` thousandths of an item at GHS 60.00 each, sent by the phone. */
async function sell(shop: DemoShop, item: Item, count = "1000") {
  seq++;
  const total = String((6000n * BigInt(count)) / 1000n);
  const record: SaleRecord2Wire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count,
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: item.name,
        unitId: item.unitId,
        unitPrice: "6000",
        variantId: item.variantId,
      },
    ],
    note: null,
    number: `R4-${String(600_000 + seq)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: total, id: newId(), method: "CASH", reference: null }],
    total,
  };
  const pushed = await ownerOf(shop)
    .post("/sync/push", {
      ops: [
        {
          occurredAt: new Date().toISOString(),
          opId: newId(),
          payload: record,
          schemaVersion: 2,
          seq,
          type: "sale.record",
        },
      ],
    })
    .expect(200);
  // Never refused for stock (A11).
  expect((pushed.body as { results: SyncOpResult[] }).results[0]).toMatchObject(
    { status: "APPLIED" },
  );
  return record;
}

const saleOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.sale.findFirstOrThrow({
      include: { lines: { include: { recipeVersion: true } } },
      where: { id: saleId },
    }),
  );
const onHand = async (shop: DemoShop, item: Item) =>
  (
    await withTenant(shop.businessId, (tx) =>
      tx.stockPosition.findFirst({ where: { variantId: item.variantId } }),
    )
  )?.onHand ?? null;
/** The movements a sale or a return caused, as "TYPE quantity item". */
const movementsOf = (shop: DemoShop, sourceId: string, items: Item[]) =>
  withTenant(shop.businessId, async (tx) =>
    (
      await tx.stockMovement.findMany({
        include: { batch: { select: { number: true } } },
        where: { sourceId },
      })
    )
      .map(
        (one) =>
          `${one.type} ${String(one.quantity)} ${String(items.findIndex((item) => item.variantId === one.variantId))}${one.batch ? ` ${one.batch.number}` : ""}`,
      )
      .sort(),
  );

/** A kitchen: rice by the kilogram, chicken by the piece, and a plate made of both. */
async function kitchen() {
  const shop = await createDemoShop(opsDb);
  const rice = await product(shop, "STOCKED", "Rice", "kg");
  const chicken = await product(shop, "STOCKED", "Chicken");
  const jollof = await product(shop, "RECIPE", "Jollof and chicken", "plate");
  return { chicken, jollof, rice, shop };
}

async function colleague(shop: DemoShop, role: "CASHIER" | "MANAGER") {
  const person = await signedUp(app);
  await opsDb.membership.create({
    data: {
      allBranches: true,
      businessId: shop.businessId,
      id: newId(),
      name: role,
      personId: person.personId,
      role,
    },
  });
  return person;
}

describe("selling a made-to-order item (S17)", () => {
  it("uses up its ingredients, flags a shortfall without blocking, and keeps its version", async () => {
    const { chicken, jollof, rice, shop } = await kitchen();
    // A tenth of a kilogram of rice at GHS 20.00 a kg, ten chicken at GHS 15.00.
    await receive(shop, rice, "100", "2000");
    await receive(shop, chicken, "10000", "1500");
    await recipe(shop, jollof, [[rice, "300"]]).expect(200);
    await recipe(shop, jollof, [
      [rice, "300"],
      [chicken, "1000"],
    ]).expect(200);
    const third = (
      await recipe(shop, jollof, [
        [rice, "250"],
        [chicken, "1000"],
      ]).expect(200)
    ).body as RecipeView;
    expect(third.version).toBe(3);

    const sale = await sell(shop, jollof);
    expect(
      await movementsOf(shop, sale.saleId, [rice, chicken, jollof]),
    ).toEqual(["RECIPE_CONSUMPTION -1000 1", "RECIPE_CONSUMPTION -250 0"]);
    // Rice was short: it goes below nothing and the sale says so.
    expect(await onHand(shop, rice)).toBe(-150n);
    expect(await onHand(shop, chicken)).toBe(9000n);
    // The plate itself holds no stock.
    expect(await onHand(shop, jollof)).toBeNull();
    const kept = await saleOf(shop, sale.saleId);
    expect(kept.flags).toEqual(["INGREDIENT_SHORT"]);
    // A quarter kilogram at GHS 20.00 and one chicken at GHS 15.00: GHS 20.00.
    expect(kept.lines[0]?.costSnapshot).toBe(2_000_000n);
    expect(kept.lines[0]?.recipeVersion?.number).toBe(3);

    // The recipe changes; the sale keeps the one it was sold under.
    const fourth = (
      await recipe(shop, jollof, [
        [rice, "200"],
        [chicken, "2000"],
      ]).expect(200)
    ).body as RecipeView;
    expect(fourth.version).toBe(4);
    expect(
      (await saleOf(shop, sale.saleId)).lines[0]?.recipeVersion?.number,
    ).toBe(3);
    // Two plates under the new recipe take twice its ingredients.
    const next = await sell(shop, jollof, "2000");
    expect(
      await movementsOf(shop, next.saleId, [rice, chicken, jollof]),
    ).toEqual(["RECIPE_CONSUMPTION -400 0", "RECIPE_CONSUMPTION -4000 1"]);
    expect(
      (await saleOf(shop, next.saleId)).lines[0]?.recipeVersion?.number,
    ).toBe(4);
  });

  it("moves nothing for an item with no recipe yet, and says nothing", async () => {
    const { jollof, shop } = await kitchen();
    const sale = await sell(shop, jollof);
    expect(await movementsOf(shop, sale.saleId, [jollof])).toEqual([]);
    const kept = await saleOf(shop, sale.saleId);
    expect(kept.flags).toEqual([]);
    expect(kept.lines[0]).toMatchObject({
      costSnapshot: null,
      recipeVersionId: null,
    });
  });

  it("takes an ingredient that keeps batches from the batch that expires first", async () => {
    const { chicken, jollof, shop } = await kitchen();
    await opsDb.product.update({
      data: { tracksBatches: true },
      where: {
        businessId_id: { businessId: shop.businessId, id: chicken.productId },
      },
    });
    await receive(shop, chicken, "1000", "1500", {
      expiresOn: "2031-06-30",
      number: "LATER",
    });
    await receive(shop, chicken, "5000", "1500", {
      expiresOn: "2031-01-31",
      number: "SOONER",
    });
    await recipe(shop, jollof, [[chicken, "2000"]]).expect(200);
    const sale = await sell(shop, jollof);
    expect(await movementsOf(shop, sale.saleId, [chicken])).toEqual([
      "RECIPE_CONSUMPTION -2000 0 SOONER",
    ]);
    expect((await saleOf(shop, sale.saleId)).flags).toEqual([]);
  });
});

describe("returning a made-to-order item", () => {
  it("puts no ingredients back unless a manager says so", async () => {
    const { chicken, jollof, rice, shop } = await kitchen();
    await receive(shop, rice, "1000", "2000");
    await receive(shop, chicken, "10000", "1500");
    await recipe(shop, jollof, [
      [rice, "250"],
      [chicken, "1000"],
    ]).expect(200);
    const sale = await sell(shop, jollof, "2000");
    const giveBack = (as: Api, ingredientsBack: boolean, path: string) => {
      const id = newId();
      return {
        id,
        sent: as.post(path, {
          id,
          lines: [
            {
              count: "1000",
              id: newId(),
              ingredientsBack,
              // What every return form sends for goods that are not
              // damaged: for a made item it puts nothing back by itself.
              restock: true,
              saleLineId: sale.lines[0]?.id ?? "",
            },
          ],
          note: null,
          overrideId: null,
          reason: "CHANGED_MIND",
          refunds: [{ amount: "6000", id: newId(), method: "CASH" }],
        }),
      };
    };
    const web = at(shop, `/sales/${sale.saleId}/returns`);
    // A cashier cannot put ingredients back.
    const cashier = await colleague(shop, "CASHIER");
    expect((await giveBack(cashier.as, true, web).sent).status).toBe(403);
    // The plate comes back and was thrown away: nothing returns to stock.
    const plain = giveBack(cashier.as, false, web);
    await plain.sent.expect(201);
    expect(await movementsOf(shop, plain.id, [rice, chicken])).toEqual([]);
    // It was never cooked: a manager puts its ingredients back.
    const unused = giveBack(
      ownerOf(shop),
      true,
      `/sales/${sale.saleId}/returns`,
    );
    await unused.sent.expect(201);
    expect(await movementsOf(shop, unused.id, [rice, chicken])).toEqual([
      "RETURN 1000 1",
      "RETURN 250 0",
    ]);
    expect(await onHand(shop, rice)).toBe(750n);
    expect(await onHand(shop, chicken)).toBe(9000n);
  });
});

describe("writing a recipe", () => {
  it("makes a new version only when it changes, newest first, with what it costs", async () => {
    const { chicken, jollof, rice, shop } = await kitchen();
    expect(await readRecipe(shop, jollof)).toMatchObject({
      baseUnit: "plate",
      cost: null,
      version: null,
      versions: [],
    });
    await receive(shop, rice, "1000", "2000");
    await receive(shop, chicken, "1000", "1500");
    const parts: [Item, string][] = [
      [rice, "250"],
      [chicken, "1000"],
    ];
    await recipe(shop, jollof, parts).expect(200);
    // The same recipe again, in another order, is the same version.
    const again = (await recipe(shop, jollof, [...parts].reverse()).expect(200))
      .body as RecipeView;
    expect(again.version).toBe(1);
    expect(again.cost).toBe("2000000");
    expect(
      again.versions[0]?.components
        .map((one) => [one.product, one.baseUnit, one.quantity, one.cost])
        .sort(),
    ).toEqual(
      [
        [chicken.name, "piece", "1000", "1500000"],
        [rice.name, "kg", "250", "500000"],
      ].sort(),
    );
    const second = (await recipe(shop, jollof, [[rice, "300"]]).expect(200))
      .body as RecipeView;
    expect(second.versions.map((version) => version.number)).toEqual([2, 1]);
    expect(second.versions[0]?.createdBy).not.toBeNull();
    const list = (await ownerOf(shop).get(at(shop, "/recipes")).expect(200))
      .body as { recipes: RecipeRow[] };
    expect(list.recipes).toEqual([
      {
        baseUnit: "plate",
        components: 1,
        product: jollof.name,
        productId: jollof.productId,
        variant: null,
        variantId: jollof.variantId,
        version: 2,
      },
    ]);
    expect(
      (
        await withTenant(shop.businessId, (tx) =>
          tx.auditEvent.findMany({
            where: { action: "recipe.changed", resourceId: jollof.variantId },
          }),
        )
      ).length,
    ).toBe(2);
  });

  it("takes only counted stock as an ingredient, for a made-to-order item only", async () => {
    const { chicken, jollof, rice, shop } = await kitchen();
    const service = await product(shop, "UNTRACKED", "Delivery");
    const other = await product(shop, "RECIPE", "Waakye", "plate");
    for (const wrong of [service, other, jollof])
      expect((await recipe(shop, jollof, [[wrong, "1000"]])).status).toBe(400);
    expect(
      (
        await recipe(shop, jollof, [
          [rice, "250"],
          [rice, "100"],
        ])
      ).status,
    ).toBe(400);
    // Counted stock has no recipe.
    expect((await recipe(shop, rice, [[chicken, "1000"]])).status).toBe(404);
    expect(
      (await ownerOf(shop).get(at(shop, `/recipes/${rice.variantId}`))).status,
    ).toBe(404);
    // And it is never received, adjusted or counted as stock.
    const received = await ownerOf(shop).post(at(shop, "/stock/receipts"), {
      branchId: shop.branchId,
      id: newId(),
      lines: [
        { cost: "100", count: "1000", id: newId(), unitId: jollof.unitId },
      ],
      note: null,
      supplier: null,
    });
    expect(received.status).toBe(400);
  });

  it("is a manager's to change, anyone's to read without cost, and nobody else's", async () => {
    const { chicken, jollof, shop } = await kitchen();
    await receive(shop, chicken, "1000", "1500");
    await recipe(shop, jollof, [[chicken, "1000"]]).expect(200);
    const cashier = await colleague(shop, "CASHIER");
    expect(
      (await recipe(shop, jollof, [[chicken, "2000"]], cashier.as)).status,
    ).toBe(403);
    const seen = await readRecipe(shop, jollof, cashier.as);
    expect(seen.version).toBe(1);
    expect(seen.cost).toBeUndefined();
    expect(seen.versions[0]?.components[0]?.cost).toBeUndefined();
    const manager = await colleague(shop, "MANAGER");
    await recipe(shop, jollof, [[chicken, "2000"]], manager.as).expect(200);
    const stranger = ownerOf(await createDemoShop(opsDb));
    expect(
      (await stranger.get(at(shop, `/recipes/${jollof.variantId}`))).status,
    ).toBe(404);
    expect(
      (await recipe(shop, jollof, [[chicken, "3000"]], stranger)).status,
    ).toBe(404);
  });
});
