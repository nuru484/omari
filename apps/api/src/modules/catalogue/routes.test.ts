import type {
  CategoryView,
  PriceChangeView,
  ProductRow,
  ProductView,
} from "@omari/core";

import { randomInt } from "node:crypto";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller } from "../../../test/person";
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

/** A barcode no other test, in this run or an earlier one, has used. */
const barcode = () => `T${String(randomInt(10 ** 12)).padStart(12, "0")}`;

const unit = (change: object = {}) => ({
  barcode: null,
  factor: "1000",
  name: "piece",
  price: "450",
  ...change,
});
const variant = (change: object = {}) => ({
  baseUnit: "piece",
  name: null,
  units: [unit()],
  ...change,
});
const input = (change: object = {}) => ({
  categoryId: null,
  kind: "STOCKED",
  name: "Milo 400g",
  tracksBatches: false,
  variants: [variant()],
  ...change,
});

const create = (who: TestMember, change: object = {}) =>
  who.as.post(`${who.path}/products`, input(change));
const made = async (who: TestMember, change: object = {}) =>
  (await create(who, change).expect(201)).body as ProductView;
const read = async (who: TestMember, id: string) =>
  (await who.as.get(`${who.path}/products/${id}`).expect(200))
    .body as ProductView;
const list = async (who: TestMember, query = "") =>
  (await who.as.get(`${who.path}/products${query}`).expect(200)).body as {
    next: null | string;
    products: ProductRow[];
  };
/** The product as its form would send it back, to change and save. */
const form = (product: ProductView, change: object = {}) => ({
  product: {
    categoryId: product.categoryId,
    kind: product.kind,
    name: product.name,
    tracksBatches: product.tracksBatches,
    variants: product.variants.map((held) => ({
      baseUnit: held.baseUnit,
      id: held.id,
      name: held.name,
      units: held.units.map((sold) => ({
        barcode: sold.barcode,
        factor: sold.factor,
        id: sold.id,
        name: sold.name,
        price: sold.price,
      })),
    })),
    ...change,
  },
  version: product.version,
});
const save = (who: TestMember, id: string, body: object) =>
  who.as.put(`${who.path}/products/${id}`, body);
const history = async (who: TestMember, id: string) =>
  (
    (await who.as.get(`${who.path}/products/${id}/prices`).expect(200))
      .body as { changes: PriceChangeView[] }
  ).changes;
const category = async (shop: TestShop, name: string) =>
  (await shop.owner.as.post(`${shop.path}/categories`, { name }).expect(201))
    .body as CategoryView;
const categories = async (who: TestMember) =>
  (
    (await who.as.get(`${who.path}/categories`).expect(200)).body as {
      categories: CategoryView[];
    }
  ).categories;

describe("products", () => {
  it("adds a product with its variants, selling units and first prices", async () => {
    const shop = await shopWithOwner(app);
    const carton = barcode();
    const product = await made(shop.owner, {
      name: "  Ideal   Milk ",
      variants: [
        variant({
          name: "Small tin",
          units: [
            unit({ price: "600" }),
            unit({
              barcode: carton,
              factor: "48000",
              name: "carton",
              price: "27000",
            }),
          ],
        }),
        variant({ name: "Large tin", units: [unit({ price: "1100" })] }),
      ],
    });

    expect(product).toMatchObject({
      imageUrl: null,
      kind: "STOCKED",
      name: "Ideal Milk",
      status: "ACTIVE",
      version: 1,
    });
    expect(
      product.variants.map((held) => [
        held.name,
        held.units.map((sold) => [sold.name, sold.factor, sold.price]),
      ]),
    ).toEqual([
      [
        "Small tin",
        [
          ["piece", "1000", "600"],
          ["carton", "48000", "27000"],
        ],
      ],
      ["Large tin", [["piece", "1000", "1100"]]],
    ]);
    expect(await read(shop.owner, product.id)).toEqual(product);

    const { products } = await list(shop.owner);
    expect(products).toEqual([
      {
        categoryId: null,
        id: product.id,
        imageUrl: null,
        kind: "STOCKED",
        name: "Ideal Milk",
        priceFrom: "600",
        priceTo: "27000",
        status: "ACTIVE",
        variants: 2,
      },
    ]);
    const changes = await history(shop.owner, product.id);
    expect(changes.map((change) => change.price).sort()).toEqual([
      "1100",
      "27000",
      "600",
    ]);
    expect(changes[0]).toMatchObject({ branchId: null, by: "Adwoa" });
    expect(
      await opsDb.auditEvent.count({
        where: { action: "product.created", resourceId: product.id },
      }),
    ).toBe(1);
    expect(
      await opsDb.outboxEvent.count({
        where: { aggregateId: product.id, type: "product.changed" },
      }),
    ).toBe(1);
  });

  it("refuses what is not a product, and a category the business does not have", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const theirs = await category(other, "Drinks");

    await create(shop.owner, { name: " " }).expect(400);
    await create(shop.owner, { variants: [] }).expect(400);
    await create(shop.owner, { kind: "RECIPE" }).expect(400);
    await create(shop.owner, {
      variants: [variant({ units: [unit({ price: "-5" })] })],
    }).expect(400);
    await create(shop.owner, { categoryId: theirs.id }).expect(400);
    expect((await list(shop.owner)).products).toEqual([]);
  });

  it("lets a Manager change the catalogue, and a Cashier or Stock keeper only read it", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    const keeper = await shop.join("STOCK_KEEPER");
    const product = await made(manager);

    for (const who of [cashier, keeper]) {
      expect(code(await create(who).expect(403))).toBe("FORBIDDEN");
      expect(code(await save(who, product.id, form(product)).expect(403))).toBe(
        "FORBIDDEN",
      );
      expect(
        code(
          await who.as
            .post(`${who.path}/products/${product.id}/archive`)
            .expect(403),
        ),
      ).toBe("FORBIDDEN");
      expect(
        code(
          await who.as
            .get(`${who.path}/products/${product.id}/prices`)
            .expect(403),
        ),
      ).toBe("FORBIDDEN");
      expect(
        code(
          await who.as
            .post(`${who.path}/categories`, { name: "X" })
            .expect(403),
        ),
      ).toBe("FORBIDDEN");
      expect((await read(who, product.id)).name).toBe("Milo 400g");
      expect((await list(who)).products).toHaveLength(1);
    }
  });

  it("INVARIANT: one business never reads or changes another's catalogue", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const product = await made(shop.owner);
    const unitId = product.variants[0]?.units[0]?.id ?? "";
    const theirs = `${other.path}/products/${product.id}`;

    await other.owner.as.get(theirs).expect(404);
    await other.owner.as.put(theirs, form(product)).expect(404);
    await other.owner.as.post(`${theirs}/archive`).expect(404);
    await other.owner.as.get(`${theirs}/prices`).expect(404);
    await other.owner.as
      .put(
        `${other.path}/selling-units/${unitId}/branch-prices/${other.branchId}`,
        { price: "1" },
      )
      .expect(404);
    // A stranger asking through the business's own address is not a member.
    await other.owner.as.get(`${shop.path}/products`).expect(404);
    await other.owner.as.get(`${shop.path}/products/${product.id}`).expect(404);
    expect((await list(other.owner)).products).toEqual([]);
    expect((await read(shop.owner, product.id)).version).toBe(1);
  });

  it("keeps a barcode to one product, and lets a product move its own between units", async () => {
    const shop = await shopWithOwner(app);
    const scanned = barcode();
    const first = await made(shop.owner, {
      variants: [
        variant({
          units: [
            unit({ barcode: scanned }),
            unit({ factor: "12000", name: "pack", price: "5000" }),
          ],
        }),
      ],
    });

    const refused = await create(shop.owner, {
      name: "Bournvita",
      variants: [variant({ units: [unit({ barcode: scanned })] })],
    }).expect(409);
    expect(refused.body).toMatchObject({
      code: "BARCODE_TAKEN",
      details: { barcode: scanned, product: "Milo 400g" },
    });
    // Another business is free to use the same barcode.
    const other = await shopWithOwner(app);
    await made(other.owner, {
      variants: [variant({ units: [unit({ barcode: scanned })] })],
    });

    // Saving it unchanged keeps the barcode; then it moves to the pack.
    const same = (await save(shop.owner, first.id, form(first)).expect(200))
      .body as ProductView;
    const [piece, pack] = same.variants[0]?.units ?? [];
    const moved = form(same);
    moved.product.variants[0]?.units.splice(
      0,
      2,
      { ...unitOf(piece), barcode: null },
      { ...unitOf(pack), barcode: scanned },
    );
    const after = (await save(shop.owner, first.id, moved).expect(200))
      .body as ProductView;
    expect(after.variants[0]?.units.map((sold) => sold.barcode)).toEqual([
      null,
      scanned,
    ]);
    // A whole barcode finds its product.
    expect(
      (await list(shop.owner, `?search=${scanned}`)).products.map(
        (row) => row.id,
      ),
    ).toEqual([first.id]);
  });

  it("changes a product from the version it was read at, archiving what the form left out", async () => {
    const shop = await shopWithOwner(app);
    const product = await made(shop.owner, {
      variants: [
        variant({
          name: "Small",
          units: [
            unit(),
            unit({ factor: "6000", name: "pack", price: "2500" }),
          ],
        }),
        variant({ name: "Large", units: [unit({ price: "900" })] }),
      ],
    });
    const [small, large] = product.variants;
    const piece = small?.units[0];

    const changed = (
      await save(shop.owner, product.id, {
        product: {
          categoryId: null,
          kind: "STOCKED",
          name: "Milo",
          tracksBatches: true,
          variants: [
            {
              baseUnit: "tin",
              id: small?.id,
              name: "Small",
              // The pack is left out, the piece costs more, a carton is new.
              units: [
                { ...unitOf(piece), price: "500" },
                unit({ factor: "24000", name: "carton", price: "11000" }),
              ],
            },
            variant({ name: "Family", units: [unit({ price: "2000" })] }),
          ],
        },
        version: 1,
      }).expect(200)
    ).body as ProductView;

    expect(changed).toMatchObject({
      name: "Milo",
      tracksBatches: true,
      version: 2,
    });
    expect(
      changed.variants.map((held) => [
        held.name,
        held.baseUnit,
        held.units.map((sold) => `${sold.name} ${sold.price}`),
      ]),
    ).toEqual([
      ["Small", "tin", ["piece 500", "carton 11000"]],
      ["Family", "piece", ["piece 2000"]],
    ]);
    expect(changed.variants[0]?.units[0]?.id).toBe(piece?.id);
    // Nothing was deleted: the variant and the unit left out are archived.
    const kept = await opsDb.$transaction([
      opsDb.variant.findFirstOrThrow({ where: { id: large?.id ?? "" } }),
      opsDb.sellingUnit.findFirstOrThrow({
        where: { id: small?.units[1]?.id ?? "" },
      }),
    ]);
    expect(kept.map((row) => row.status)).toEqual(["ARCHIVED", "ARCHIVED"]);
    // Three first prices, then the piece's new price and two new units.
    expect(await history(shop.owner, product.id)).toHaveLength(6);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "product.changed", resourceId: product.id },
    });
    expect(audit.before).toMatchObject({ name: "Milo 400g" });
    expect(audit.after).toMatchObject({ name: "Milo" });

    // The form read before that change can no longer save over it.
    expect(
      code(await save(shop.owner, product.id, form(product)).expect(409)),
    ).toBe("CONFLICT");
    expect((await read(shop.owner, product.id)).name).toBe("Milo");
  });

  it("records a price only when it changed, and refuses another product's variant or unit", async () => {
    const shop = await shopWithOwner(app);
    const product = await made(shop.owner);
    const other = await made(shop.owner, { name: "Bournvita" });

    const same = (await save(shop.owner, product.id, form(product)).expect(200))
      .body as ProductView;
    expect(await history(shop.owner, product.id)).toHaveLength(1);

    const foreignVariant = form(same);
    foreignVariant.product.variants[0] = {
      ...variantOf(other.variants[0]),
      name: null,
    };
    await save(shop.owner, product.id, foreignVariant).expect(400);
    const foreignUnit = form(same);
    foreignUnit.product.variants[0]?.units.splice(
      0,
      1,
      unitOf(other.variants[0]?.units[0]),
    );
    await save(shop.owner, product.id, foreignUnit).expect(400);
    expect((await read(shop.owner, product.id)).version).toBe(2);
    expect((await read(shop.owner, other.id)).version).toBe(1);
  });

  it("archives a product out of the lists and brings it back, keeping it whole", async () => {
    const shop = await shopWithOwner(app);
    const product = await made(shop.owner);
    const at = `${shop.path}/products/${product.id}`;

    const archived = (await shop.owner.as.post(`${at}/archive`).expect(200))
      .body as ProductView;
    expect(archived).toMatchObject({ status: "ARCHIVED", version: 2 });
    expect((await list(shop.owner)).products).toEqual([]);
    expect(
      (await list(shop.owner, "?status=ARCHIVED")).products.map(
        (row) => row.id,
      ),
    ).toEqual([product.id]);
    // An archived product is not edited until it is brought back.
    expect(
      code(await save(shop.owner, product.id, form(archived)).expect(409)),
    ).toBe("CONFLICT");
    await shop.owner.as.post(`${at}/archive`).expect(200);

    const restored = (await shop.owner.as.post(`${at}/restore`).expect(200))
      .body as ProductView;
    expect(restored).toMatchObject({ status: "ACTIVE", version: 3 });
    expect(restored.variants).toEqual(product.variants);
    expect(
      await opsDb.auditEvent.count({
        where: {
          action: { in: ["product.archived", "product.restored"] },
          resourceId: product.id,
        },
      }),
    ).toBe(2);
  });

  it("lists by name, fifty at a time, and finds by part of a name or by category", async () => {
    const shop = await shopWithOwner(app);
    const drinks = await category(shop, "Drinks");
    for (let n = 1; n <= 52; n++)
      await made(shop.owner, {
        categoryId: n === 7 ? drinks.id : null,
        name: `Item ${String(n).padStart(2, "0")}`,
      });

    const first = await list(shop.owner);
    expect(first.products).toHaveLength(50);
    expect(first.products[0]?.name).toBe("Item 01");
    const second = await list(shop.owner, `?after=${first.next ?? ""}`);
    expect(second.products.map((row) => row.name)).toEqual([
      "Item 51",
      "Item 52",
    ]);
    expect(second.next).toBeNull();

    expect((await list(shop.owner, "?search=ITEM%200")).products).toHaveLength(
      9,
    );
    expect(
      (await list(shop.owner, `?categoryId=${drinks.id}`)).products.map(
        (row) => row.name,
      ),
    ).toEqual(["Item 07"]);
    expect((await list(shop.owner, "?categoryId=none")).products).toHaveLength(
      50,
    );
    await shop.owner.as.get(`${shop.path}/products?status=GONE`).expect(400);
  });

  it("leaves a suspended business reading its catalogue and changing nothing", async () => {
    const shop = await shopWithOwner(app);
    const product = await made(shop.owner);
    await opsDb.business.update({
      data: { status: "SUSPENDED" },
      where: { id: shop.businessId },
    });

    expect((await read(shop.owner, product.id)).name).toBe("Milo 400g");
    expect(code(await create(shop.owner).expect(403))).toBe(
      "BUSINESS_SUSPENDED",
    );
    expect(
      code(await save(shop.owner, product.id, form(product)).expect(403)),
    ).toBe("BUSINESS_SUSPENDED");
  });
});

describe("a product's picture", () => {
  const photo = (width = 1600, height = 1200) =>
    sharp({
      create: {
        background: { b: 40, g: 120, r: 200 },
        channels: 3,
        height,
        width,
      },
    })
      .jpeg()
      .toBuffer();

  it("is shrunk, kept as WebP, and served to anyone by its own address", async () => {
    const shop = await shopWithOwner(app);
    const product = await made(shop.owner);
    const at = `${shop.path}/products/${product.id}/image`;

    const pictured = (await shop.owner.as.upload(at, await photo()).expect(200))
      .body as ProductView;

    expect(pictured.imageUrl).toMatch(
      new RegExp(`^/images/${shop.businessId}/[0-9A-Za-z]{22}\\.webp$`),
    );
    // A picture never takes the form's version: an open edit still saves.
    expect(pictured.version).toBe(product.version);
    expect((await list(shop.owner)).products[0]?.imageUrl).toBe(
      pictured.imageUrl,
    );
    const served = await caller(app)
      .get(pictured.imageUrl ?? "")
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          done(null, Buffer.concat(chunks));
        });
      })
      .expect(200);
    expect(served.headers["content-type"]).toBe("image/webp");
    expect(served.headers["cache-control"]).toContain("immutable");
    const kept = await sharp(served.body as Buffer).metadata();
    expect([kept.format, kept.width, kept.height]).toEqual(["webp", 640, 480]);

    // A new picture is a new address; taking it away leaves none.
    const again = (
      await shop.owner.as.upload(at, await photo(300, 300)).expect(200)
    ).body as ProductView;
    expect(again.imageUrl).not.toBe(pictured.imageUrl);
    const bare = (await shop.owner.as.post(`${at}/remove`).expect(200))
      .body as ProductView;
    expect(bare.imageUrl).toBeNull();
    await shop.owner.as.post(`${at}/remove`).expect(200);
    expect(
      await opsDb.auditEvent.count({
        where: {
          action: { in: ["product.image_set", "product.image_removed"] },
          resourceId: product.id,
        },
      }),
    ).toBe(3);
  });

  it("refuses what is not a picture, and a picture from someone who may not change the catalogue", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const other = await shopWithOwner(app);
    const product = await made(shop.owner);
    const at = (path: string) => `${path}/products/${product.id}/image`;
    const picture = await photo(200, 200);

    for (const bytes of [
      Buffer.from("%PDF-1.7\nnot a picture"),
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]),
      Buffer.alloc(0),
    ])
      expect(
        code(await shop.owner.as.upload(at(shop.path), bytes).expect(422)),
      ).toBe("FILE_REJECTED");
    await shop.owner.as
      .upload(at(shop.path), Buffer.alloc(5 * 1024 * 1024 + 1))
      .expect(400);
    expect(
      code(await cashier.as.upload(at(shop.path), picture).expect(403)),
    ).toBe("FORBIDDEN");
    await other.owner.as.upload(at(other.path), picture).expect(404);
    expect((await read(shop.owner, product.id)).imageUrl).toBeNull();

    await caller(app)
      .get(`/images/${shop.businessId}/${"0".repeat(22)}.webp`)
      .expect(404);
    await caller(app)
      .get(`/images/${shop.businessId}/..%2Fsecret.webp`)
      .expect(400);
  });
});

describe("a branch's own price", () => {
  it("is set, changed and taken back, each time joining the history", async () => {
    const shop = await shopWithOwner(app);
    const product = await made(shop.owner);
    const unitId = product.variants[0]?.units[0]?.id ?? "";
    const at = `${shop.path}/selling-units/${unitId}/branch-prices/${shop.branchId}`;
    const own = async (price: null | string) =>
      ((await shop.owner.as.put(at, { price }).expect(200)).body as ProductView)
        .variants[0]?.units[0]?.branchPrices;

    expect(await own("500")).toEqual([
      { branchId: shop.branchId, price: "500" },
    ]);
    expect(await own("500")).toHaveLength(1);
    expect(await own("550")).toEqual([
      { branchId: shop.branchId, price: "550" },
    ]);
    expect(await own(null)).toEqual([]);

    const changes = await history(shop.owner, product.id);
    expect(changes.map((change) => [change.branchId, change.price])).toEqual([
      [shop.branchId, null],
      [shop.branchId, "550"],
      [shop.branchId, "500"],
      [null, "450"],
    ]);
    await shop.owner.as.put(at, { price: "-1" }).expect(400);
  });

  it("is for a Manager only in the branches they work in", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      (
        await shop.owner.as
          .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Two" })
          .expect(201)
      ).body as { id: string }
    ).id;
    const manager = await shop.join("MANAGER", { branchIds: [second] });
    const cashier = await shop.join("CASHIER");
    const product = await made(shop.owner);
    const unitId = product.variants[0]?.units[0]?.id ?? "";
    const at = (branchId: string) =>
      `${shop.path}/selling-units/${unitId}/branch-prices/${branchId}`;

    await manager.as.put(at(second), { price: "480" }).expect(200);
    expect(
      code(
        await manager.as.put(at(shop.branchId), { price: "480" }).expect(403),
      ),
    ).toBe("FORBIDDEN");
    expect(
      code(await cashier.as.put(at(second), { price: "1" }).expect(403)),
    ).toBe("FORBIDDEN");
  });
});

describe("categories", () => {
  it("are kept in the business's own order, with how many products each holds", async () => {
    const shop = await shopWithOwner(app);
    const drinks = await category(shop, "Drinks");
    const tins = await category(shop, "  Tinned   food ");
    const soap = await category(shop, "Soap");
    await made(shop.owner, { categoryId: drinks.id });
    await made(shop.owner, { categoryId: drinks.id, name: "Malt" });

    expect(await categories(shop.owner)).toEqual([
      { id: drinks.id, name: "Drinks", products: 2 },
      { id: tins.id, name: "Tinned food", products: 0 },
      { id: soap.id, name: "Soap", products: 0 },
    ]);

    const at = `${shop.path}/categories`;
    expect(
      code(await shop.owner.as.post(at, { name: "drinks" }).expect(409)),
    ).toBe("NAME_TAKEN");
    expect(
      code(
        await shop.owner.as
          .put(`${at}/${soap.id}`, { name: "DRINKS" })
          .expect(409),
      ),
    ).toBe("NAME_TAKEN");
    await shop.owner.as
      .put(`${at}/${soap.id}`, { name: "Soap and care" })
      .expect(204);

    const order = [soap.id, drinks.id, tins.id];
    const moved = (
      (await shop.owner.as.put(`${at}/order`, { ids: order }).expect(200))
        .body as { categories: CategoryView[] }
    ).categories;
    expect(moved.map((row) => row.name)).toEqual([
      "Soap and care",
      "Drinks",
      "Tinned food",
    ]);
    // An order that leaves one out, or names one twice, is refused.
    await shop.owner.as.put(`${at}/order`, { ids: order.slice(1) }).expect(409);
    await shop.owner.as
      .put(`${at}/order`, { ids: [soap.id, soap.id, tins.id] })
      .expect(409);
  });

  it("can be removed, leaving its products with no category", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const drinks = await category(shop, "Drinks");
    const product = await made(shop.owner, { categoryId: drinks.id });
    const remove = (who: TestShop) =>
      who.owner.as.post(`${who.path}/categories/${drinks.id}/remove`);

    await remove(other).expect(404);
    await remove(shop).expect(204);
    await remove(shop).expect(404);

    expect(await categories(shop.owner)).toEqual([]);
    expect((await read(shop.owner, product.id)).categoryId).toBeNull();
  });
});

function unitOf(
  sold: ProductView["variants"][number]["units"][number] | undefined,
) {
  if (!sold) throw new Error("no such unit");
  return {
    barcode: sold.barcode,
    factor: sold.factor,
    id: sold.id,
    name: sold.name,
    price: sold.price,
  };
}

function variantOf(held: ProductView["variants"][number] | undefined) {
  if (!held) throw new Error("no such variant");
  return {
    baseUnit: held.baseUnit,
    id: held.id,
    name: held.name,
    units: held.units.map(unitOf),
  };
}
