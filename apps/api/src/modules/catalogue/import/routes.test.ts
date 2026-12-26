import type {
  ImportPlan,
  ProductRow,
  ProductView,
  StarterChoice,
  StarterResult,
} from "@omari/core";

import { randomInt } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../../test/db";
import {
  shopWithOwner,
  type TestMember,
  type TestShop,
} from "../../../../test/shop";
import { createApp } from "../../../app";
import { appDb, opsDb } from "../../../platform/db";
import { mountRoutes } from "../../../routes";
import { csvLine } from "../../../platform/csv";
import { IMPORT_COLUMNS, IMPORT_TEMPLATE } from "./read-import";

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
const barcode = () => `T${String(randomInt(10 ** 12)).padStart(12, "0")}`;

/** Sends a sheet as the web does: the text itself as the body. */
const send = (
  who: TestMember,
  path: "" | "/preview",
  csv: string,
  branchId?: string,
) =>
  who.as
    .post(
      `${who.path}/imports/products${path}${branchId ? `?branchId=${branchId}` : ""}`,
    )
    .set("Content-Type", "text/csv")
    .send(csv);
const plan = async (request: ReturnType<typeof send>) =>
  (await request.expect(200)).body as ImportPlan;
const products = async (who: TestMember, query = "") =>
  (
    (await who.as.get(`${who.path}/products${query}`).expect(200)).body as {
      products: ProductRow[];
    }
  ).products;
const sheet = (...rows: string[][]) =>
  [IMPORT_COLUMNS, ...rows].map(csvLine).join("\r\n");
// The template's barcode would clash between tests: give each its own.
const template = () => IMPORT_TEMPLATE.replace("6001068627301", barcode());

describe("importing products", () => {
  it("gives the template as a sheet to start from", async () => {
    const shop = await shopWithOwner(app);
    const got = await shop.owner.as
      .get(`${shop.path}/imports/products/template`)
      .expect(200);
    expect(got.headers["content-type"]).toContain("text/csv");
    expect(got.headers["content-disposition"]).toContain("omari-products.csv");
    expect(got.text).toBe(IMPORT_TEMPLATE);
  });

  it("previews without changing anything, then creates what the preview promised", async () => {
    const shop = await shopWithOwner(app);
    const csv = template();
    const promised = {
      newCategories: ["Drinks", "Shoes"],
      problemCount: 0,
      problems: [],
      products: 2,
      rows: 4,
      skipped: [],
      units: 4,
      variants: 3,
      withStock: 3,
    };

    expect(
      await plan(send(shop.owner, "/preview", csv, shop.branchId)),
    ).toEqual(promised);
    expect(await products(shop.owner)).toEqual([]);

    expect(await plan(send(shop.owner, "", csv, shop.branchId))).toEqual(
      promised,
    );
    const listed = await products(shop.owner);
    expect(listed.map((row) => [row.name, row.priceFrom, row.priceTo])).toEqual(
      [
        ["Ladies sandal", "12000", "12000"],
        ["Milo 400g", "4550", "105000"],
      ],
    );
    const milo = (
      await shop.owner.as
        .get(`${shop.path}/products/${listed[1]?.id ?? ""}`)
        .expect(200)
    ).body as ProductView;
    expect(milo.categoryId).not.toBeNull();
    expect(milo.variants[0]?.units.map((unit) => unit.name)).toEqual([
      "piece",
      "carton",
    ]);

    // Opening stock is a movement and a position at the branch, with its cost.
    const variantId = milo.variants[0]?.id ?? "";
    const [movement, position] = await opsDb.$transaction([
      opsDb.stockMovement.findFirstOrThrow({ where: { variantId } }),
      opsDb.stockPosition.findFirstOrThrow({ where: { variantId } }),
    ]);
    expect(movement).toMatchObject({
      branchId: shop.branchId,
      quantity: 36_000n,
      sourceType: "import",
      type: "OPENING",
      unitCost: 3_800_000n,
    });
    expect(position).toMatchObject({
      averageCost: 3_800_000n,
      branchId: shop.branchId,
      onHand: 36_000n,
    });
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "catalogue.imported", businessId: shop.businessId },
    });
    // 36 at 38.00, 4 and 6 at 85.00: GHS 2,218.00.
    expect(audit.after).toMatchObject({
      openingValue: "221800",
      products: 2,
      withStock: 3,
    });

    // The same sheet again makes nothing twice.
    const again = await plan(send(shop.owner, "", csv, shop.branchId));
    expect(again).toMatchObject({ products: 0, withStock: 0 });
    expect(again.skipped.map((row) => row.name)).toEqual([
      "Milo 400g",
      "Ladies sandal",
    ]);
    expect(await products(shop.owner)).toHaveLength(2);
    expect(await opsDb.stockMovement.count({ where: { variantId } })).toBe(1);
  });

  it("creates the rows that read, and reports the rest with their lines", async () => {
    const shop = await shopWithOwner(app);
    const scanned = barcode();
    await shop.owner.as
      .post(`${shop.path}/products`, {
        categoryId: null,
        kind: "STOCKED",
        name: "Bournvita",
        tracksBatches: false,
        variants: [
          {
            baseUnit: "piece",
            name: null,
            units: [
              { barcode: scanned, factor: "1000", name: "piece", price: "100" },
            ],
          },
        ],
      })
      .expect(201);

    const done = await plan(
      send(
        shop.owner,
        "",
        sheet(
          ["Sugar", "", "", "", "", "", "12", "", "", ""],
          ["BOURNVITA", "", "", "", "", "", "40", "", "", ""],
          ["Salt", "", "", "", "", "", "free", "", "", ""],
          ["Gari", "", "", "", "", "", "9", scanned, "", ""],
        ),
      ),
    );

    expect(done).toMatchObject({ problemCount: 2, products: 1, rows: 4 });
    expect(done.skipped).toEqual([{ line: 3, name: "BOURNVITA" }]);
    expect(done.problems).toEqual([
      { column: "price", line: 4, message: "Enter a price, such as 4.50." },
      {
        column: "barcode",
        line: 5,
        message: `The barcode ${scanned} is already on another product.`,
      },
    ]);
    expect((await products(shop.owner)).map((row) => row.name)).toEqual([
      "Bournvita",
      "Sugar",
    ]);
  });

  it("needs a branch for opening stock, one the importer may change stock in", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      (
        await shop.owner.as
          .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Two" })
          .expect(201)
      ).body as { id: string }
    ).id;
    const manager = await shop.join("MANAGER", { branchIds: [second] });
    const csv = template();

    await send(shop.owner, "/preview", csv).expect(400);
    await send(shop.owner, "", csv).expect(400);
    await send(shop.owner, "", csv, shop.businessId).expect(400);
    expect(code(await send(manager, "", csv, shop.branchId).expect(403))).toBe(
      "FORBIDDEN",
    );
    expect(await products(shop.owner)).toEqual([]);

    expect((await plan(send(manager, "", csv, second))).products).toBe(2);
    expect(
      await opsDb.stockPosition.count({
        where: { branchId: second, businessId: shop.businessId },
      }),
    ).toBe(3);
  });

  it("is for whoever may change the catalogue, in their own business", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const other: TestShop = await shopWithOwner(app);
    const csv = sheet(["Sugar", "", "", "", "", "", "12", "", "", ""]);

    for (const path of ["", "/preview"] as const) {
      expect(code(await send(cashier, path, csv).expect(403))).toBe(
        "FORBIDDEN",
      );
      await other.owner.as
        .post(`${shop.path}/imports/products${path}`)
        .set("Content-Type", "text/csv")
        .send(csv)
        .expect(404);
    }
    await cashier.as.get(`${shop.path}/imports/products/template`).expect(200);
    expect(await products(shop.owner)).toEqual([]);
    expect(await products(other.owner)).toEqual([]);
  });

  it("refuses a file that is not a products sheet, and one too large to read", async () => {
    const shop = await shopWithOwner(app);
    const empty = await plan(send(shop.owner, "/preview", ""));
    expect(empty).toMatchObject({ problemCount: 1, products: 0 });
    expect(empty.problems[0]?.line).toBe(0);
    await send(shop.owner, "", "x".repeat(2 * 1024 * 1024 + 1)).expect(400);
  });

  it("imports two thousand products with opening stock in one go", async () => {
    const shop = await shopWithOwner(app);
    const rows = Array.from({ length: 2000 }, (_, n) => [
      `Product ${String(n).padStart(4, "0")} with a name of ordinary length`,
      `Shelf ${String(n % 20)}`,
      "",
      "piece",
      "piece",
      "1",
      String(100 + n),
      "",
      String(n % 50),
      "0.75",
    ]);
    const started = Date.now();

    const done = await plan(
      send(shop.owner, "", sheet(...rows), shop.branchId),
    );

    // Forty of them have nothing in stock, which is no opening stock.
    expect(done).toMatchObject({
      problemCount: 0,
      products: 2000,
      units: 2000,
      withStock: 1960,
    });
    expect(done.newCategories).toHaveLength(20);
    // Well inside a request: the whole sheet is a handful of statements.
    expect(Date.now() - started).toBeLessThan(25_000);
    expect(
      await opsDb.stockPosition.count({
        where: { businessId: shop.businessId },
      }),
    ).toBe(1960);
    // On a database busy with every other test file, this one takes longer.
  }, 40_000);
});

describe("choosing from Omari's own list", () => {
  const take = (who: TestMember, items: StarterChoice["items"]) =>
    who.as.post(`${who.path}/products/starter`, { items });

  it("adds each at the shop's price, with its category, pack and expiry dates, once", async () => {
    const shop = await shopWithOwner(app);
    const items = [
      {
        name: "Sachet Water 500ml",
        packPrice: "1200",
        price: "50",
        tracksBatches: true,
      },
      { name: "Sugar Bread", price: "1500", tracksBatches: false },
    ];
    const taken = (await take(shop.owner, items).expect(201))
      .body as StarterResult;
    expect(taken).toEqual({ added: 2, skipped: [] });

    const [water] = await products(shop.owner, "?search=Sachet");
    const whole = (
      await shop.owner.as
        .get(`${shop.path}/products/${water?.id ?? ""}`)
        .expect(200)
    ).body as ProductView;
    expect(whole).toMatchObject({
      kind: "STOCKED",
      name: "Sachet Water 500ml",
      tracksBatches: true,
      variants: [
        {
          baseUnit: "sachet",
          units: [
            { factor: "1000", name: "sachet", price: "50" },
            { factor: "30000", name: "bag", price: "1200" },
          ],
        },
      ],
    });
    expect(whole.categoryId).not.toBeNull();
    const [bread] = await products(shop.owner, "?search=Sugar");
    expect(
      (
        (
          await shop.owner.as
            .get(`${shop.path}/products/${bread?.id ?? ""}`)
            .expect(200)
        ).body as ProductView
      ).tracksBatches,
    ).toBe(false);

    expect(
      (await shop.owner.as.get(`${shop.path}/products/starter`).expect(200))
        .body,
    ).toMatchObject({ taken: ["Sachet Water 500ml", "Sugar Bread"] });
    // Taken again, nothing is made twice and nothing is changed.
    expect((await take(shop.owner, items).expect(201)).body).toEqual({
      added: 0,
      skipped: ["Sachet Water 500ml", "Sugar Bread"],
    });
  });

  it("takes only what is listed, never for nothing, and only from whoever keeps the products", async () => {
    const shop = await shopWithOwner(app);
    const one = { name: "Sugar Bread", price: "1500", tracksBatches: false };
    await take(shop.owner, [{ ...one, price: "0" }]).expect(400);
    await take(shop.owner, [{ ...one, name: "Not on the list" }]).expect(400);
    await take(await shop.join("CASHIER"), [one]).expect(403);
    expect(await products(shop.owner)).toEqual([]);
  });
});
