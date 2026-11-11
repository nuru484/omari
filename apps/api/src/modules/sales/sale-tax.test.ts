import {
  Money,
  newId,
  type PhoneTax,
  type SaleReceiptView,
  type SaleRecord2Wire,
  type SaleView,
  type SyncOpResult,
  taxOf,
  taxPartToWire,
  type TaxRate,
  type TaxSettingsView,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { createCustomerSale } from "./customer-sale.usecase";

/*
 * Tax on sales (design 7.23, build plan 7.2): each line keeps the tax it
 * was charged, by rule, as the phone worked it out; the server checks the
 * sums, keeps the snapshot, and says when it was charged by rules that
 * were not the ones in force. Receipts show it with the TIN, and a return
 * takes its share back.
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

const TIN = "C0012345678";
const asOwner = (shop: DemoShop) => {
  const call = (method: "get" | "post" | "put", path: string) =>
    request(app)
      [method](`/v1/businesses/${shop.businessId}${path}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`);
  return {
    get: (path: string) => call("get", path),
    post: (path: string, body: object) => call("post", path).send(body),
    put: (path: string, body: object) => call("put", path).send(body),
  };
};

/** A shop that charges tax, and the rules its phone would hold for a standard product. */
async function taxedShop(inclusive: boolean) {
  const shop = await createDemoShop(opsDb, { onHand: 100_000n });
  const view = (
    await asOwner(shop)
      .put("/tax", { enabled: true, inclusive, tin: TIN })
      .expect(200)
  ).body as TaxSettingsView;
  const rates: TaxRate[] = (view.categories[0]?.rules ?? []).map(
    ({ id, name, rateBp }) => ({ id, name, rateBp }),
  );
  const exempt = view.categories.find((category) => !category.isDefault);
  return { exemptId: exempt?.id ?? "", rates, shop };
}

/** What a phone sends for an amount: the parts worked out by the function both ends share. */
const partsOf = (amount: bigint, rates: TaxRate[], inclusive: boolean) =>
  taxOf(Money.of(amount), rates, inclusive).parts.map(taxPartToWire);

let counter = 0;
/** Two Milo at GHS 45.00: GHS 90.00 before any tax on top. */
const saleOf = (shop: DemoShop, change: object = {}, lineChange: object = {}) =>
  ({
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "2000",
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: "9000",
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
        ...lineChange,
      },
    ],
    note: null,
    number: `K7-${String(900_000 + ++counter)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: "9000", id: newId(), method: "CASH", reference: null }],
    total: "9000",
    ...change,
  }) as SaleRecord2Wire;
const cash = (amount: string) => [
  { amount, id: newId(), method: "CASH" as const, reference: null },
];

let seq = 0;
const push = async (shop: DemoShop, record: SaleRecord2Wire) =>
  (
    (
      await request(app)
        .post("/v1/sync/push")
        .set("Authorization", `Bearer ${shop.deviceToken}`)
        .send({
          ops: [
            {
              occurredAt: new Date().toISOString(),
              opId: newId(),
              payload: record,
              schemaVersion: 2,
              seq: ++seq,
              type: "sale.record",
            },
          ],
        })
        .expect(200)
    ).body as { results: SyncOpResult[] }
  ).results[0];
const viewOf = async (shop: DemoShop, saleId: string) =>
  (await asOwner(shop).get(`/sales/${saleId}`).expect(200)).body as SaleView;
const keptOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, async (tx) => ({
    lines: await tx.saleLine.findMany({ where: { saleId } }),
    sale: await tx.sale.findFirstOrThrow({ where: { id: saleId } }),
  }));

describe("a sale that carries tax", () => {
  it("keeps the tax added on top of each line, by rule, and shows it with the TIN on the receipt", async () => {
    const { rates, shop } = await taxedShop(false);
    const record = saleOf(
      shop,
      { taxInclusive: false, tenders: cash("10800"), total: "10800" },
      { lineTotal: "10800", taxParts: partsOf(9000n, rates, false) },
    );
    expect(await push(shop, record)).toMatchObject({ status: "APPLIED" });

    const kept = await keptOf(shop, record.saleId);
    expect(kept.sale).toMatchObject({
      flags: [],
      tax: 1800n,
      taxInclusive: false,
      total: 10_800n,
    });
    expect(kept.lines[0]).toMatchObject({
      lineTotal: 10_800n,
      tax: 1800n,
      taxAdded: 1800n,
    });
    const view = await viewOf(shop, record.saleId);
    expect(view.tax).toEqual({
      inclusive: false,
      parts: [
        { amount: "1350", name: "VAT", rateBp: 1500 },
        { amount: "225", name: "GETFund Levy", rateBp: 250 },
        { amount: "225", name: "NHIL", rateBp: 250 },
      ],
      total: "1800",
    });
    const receipt = (
      await request(app)
        .get(`/v1/receipts/${(view.receiptPath ?? "").replace("/r/", "")}`)
        .expect(200)
    ).body as SaleReceiptView;
    expect(receipt).toMatchObject({ tax: view.tax, tin: TIN, total: "10800" });
  });

  it("keeps the tax found inside each line where prices hold it", async () => {
    const { rates, shop } = await taxedShop(true);
    const record = saleOf(shop, {}, { taxParts: partsOf(9000n, rates, true) });
    expect(await push(shop, record)).toMatchObject({ status: "APPLIED" });
    const kept = await keptOf(shop, record.saleId);
    expect(kept.sale).toMatchObject({
      flags: [],
      tax: 1500n,
      taxInclusive: true,
      total: 9000n,
    });
    expect(kept.lines[0]).toMatchObject({ tax: 1500n, taxAdded: 0n });
    expect((await viewOf(shop, record.saleId)).tax).toMatchObject({
      inclusive: true,
      total: "1500",
    });
  });

  it("is refused when its tax does not add up, and never repaired", async () => {
    const { rates, shop } = await taxedShop(false);
    const [vat, ...levies] = partsOf(9000n, rates, false);
    const wrong = saleOf(
      shop,
      { taxInclusive: false, tenders: cash("10800"), total: "10800" },
      {
        lineTotal: "10800",
        taxParts: [{ ...vat, amount: "1349" }, ...levies],
      },
    );
    expect(await push(shop, wrong)).toMatchObject({
      code: "AMOUNT_MISMATCH",
      status: "REJECTED",
    });
    // The tax left off the line's total is refused the same way.
    const short = saleOf(
      shop,
      { taxInclusive: false },
      { taxParts: partsOf(9000n, rates, false) },
    );
    expect(await push(shop, short)).toMatchObject({ status: "REJECTED" });
  });

  it("stands, and says so, when the phone charged by rules that were not the ones in force", async () => {
    const { exemptId, rates, shop } = await taxedShop(true);
    const flagsOf = async (record: SaleRecord2Wire) => {
      expect(await push(shop, record)).toMatchObject({ status: "APPLIED" });
      return (await keptOf(shop, record.saleId)).sale.flags;
    };
    // The phone had not heard tax was turned on.
    expect(await flagsOf(saleOf(shop))).toEqual(["TAX_DIFFERS"]);
    // It charged a rate the business does not have.
    const stale = rates.map((rate, index) =>
      index === 0 ? { ...rate, rateBp: 1250 } : rate,
    );
    expect(
      await flagsOf(
        saleOf(shop, {}, { taxParts: partsOf(9000n, stale, true) }),
      ),
    ).toEqual(["TAX_DIFFERS"]);
    // It added the tax on top where the business's prices hold it.
    expect(
      await flagsOf(
        saleOf(
          shop,
          { taxInclusive: false, tenders: cash("10800"), total: "10800" },
          { lineTotal: "10800", taxParts: partsOf(9000n, rates, false) },
        ),
      ),
    ).toEqual(["TAX_DIFFERS"]);

    // An exempt product carries none: charged none, it is as it should be.
    const { productId } = await withTenant(shop.businessId, (tx) =>
      tx.variant.findFirstOrThrow({
        select: { productId: true },
        where: { id: shop.variantId },
      }),
    );
    await asOwner(shop)
      .put(`/products/${productId}/tax-category`, { categoryId: exemptId })
      .expect(204);
    expect(await flagsOf(saleOf(shop))).toEqual([]);
    expect(
      await flagsOf(
        saleOf(shop, {}, { taxParts: partsOf(9000n, rates, true) }),
      ),
    ).toEqual(["TAX_DIFFERS"]);

    // With tax off, a sale that carries tax says so, and one without does not.
    const off = await createDemoShop(opsDb, { onHand: 100_000n });
    expect(await push(off, saleOf(off))).toMatchObject({ status: "APPLIED" });
    const taxed = saleOf(off, {}, { taxParts: partsOf(9000n, rates, true) });
    await push(off, taxed);
    expect((await keptOf(off, taxed.saleId)).sale).toMatchObject({
      flags: ["TAX_DIFFERS"],
      tax: 1500n,
    });
  });

  it("holds the tax of a sale that is only an amount inside the amount, at the counter and at the shop's own code", async () => {
    const { rates, shop } = await taxedShop(false);
    const quick = saleOf(shop, {
      kind: "AMOUNT_ONLY",
      lines: [],
      note: "Paid at the door",
      taxParts: partsOf(9000n, rates, true),
    });
    expect(await push(shop, quick)).toMatchObject({ status: "APPLIED" });
    expect((await keptOf(shop, quick.saleId)).sale).toMatchObject({
      flags: [],
      tax: 1500n,
      taxInclusive: true,
    });
    // A customer who typed GHS 60.00 at the shop's code: GHS 10.00 of it is tax.
    const made = await withTenant(shop.businessId, (tx) =>
      createCustomerSale(tx, {
        amount: 6000n,
        branchId: shop.branchId,
        businessId: shop.businessId,
        capMinutes: 30,
        waitMinutes: 10,
      }),
    );
    const kept = (await keptOf(shop, made.saleId)).sale;
    expect(kept).toMatchObject({ tax: 1000n, taxInclusive: true });
    expect(kept.taxParts).toMatchObject([
      { amount: "750", name: "VAT" },
      { amount: "125", name: "GETFund Levy" },
      { amount: "125", name: "NHIL" },
    ]);
  });

  it("gives its share of the tax back with a return, exactly over several returns", async () => {
    const { rates, shop } = await taxedShop(false);
    // 3 at GHS 0.33 is GHS 0.99: 20 pesewas of tax on top, which no return splits evenly.
    const record = saleOf(
      shop,
      { taxInclusive: false, tenders: cash("119"), total: "119" },
      {
        count: "3000",
        lineTotal: "119",
        taxParts: partsOf(99n, rates, false),
        unitPrice: "33",
      },
    );
    expect(await push(shop, record)).toMatchObject({ status: "APPLIED" });
    const [line] = (await keptOf(shop, record.saleId)).lines;
    const giveBack = async (count: string, amount: string) => {
      const id = newId();
      await asOwner(shop)
        .post(`/sales/${record.saleId}/returns`, {
          id,
          lines: [
            {
              count,
              id: newId(),
              ingredientsBack: false,
              restock: true,
              saleLineId: line?.id ?? "",
            },
          ],
          note: null,
          overrideId: null,
          reason: "CHANGED_MIND",
          refunds: [{ amount, id: newId(), method: "CASH" }],
        })
        .expect(201);
      return withTenant(shop.businessId, (tx) =>
        tx.saleReturn.findFirstOrThrow({ where: { id } }),
      );
    };
    const first = await giveBack("1000", "40");
    const rest = await giveBack("2000", "79");
    expect([first.total, rest.total]).toEqual([40n, 79n]);
    // 7 pesewas of tax with the first, 13 with the rest: all 20, and no more.
    expect([first.tax, rest.tax]).toEqual([7n, 13n]);
    const parts = [first, rest].flatMap(
      (one) => one.taxParts as { amount: string; name: string }[],
    );
    expect(parts.reduce((sum, part) => sum + Number(part.amount), 0)).toBe(20);
    expect(new Set(parts.map((part) => part.name))).toEqual(
      new Set(["VAT", "GETFund Levy", "NHIL"]),
    );
  });
});

describe("the tax a phone is sent", () => {
  it("is every category's rules and each product's category, and nothing while tax is off", async () => {
    const pull = async (shop: DemoShop) =>
      (
        await request(app)
          .get("/v1/sync/pull")
          .set("Authorization", `Bearer ${shop.deviceToken}`)
          .expect(200)
      ).body as {
        changes: { products: { id: string; taxCategoryId: null | string }[] };
        settings: { tax: PhoneTax };
      };
    const off = await createDemoShop(opsDb);
    expect((await pull(off)).settings.tax).toEqual({
      categories: [],
      enabled: false,
      inclusive: true,
    });

    const { exemptId, rates, shop } = await taxedShop(false);
    const { productId } = await withTenant(shop.businessId, (tx) =>
      tx.variant.findFirstOrThrow({
        select: { productId: true },
        where: { id: shop.variantId },
      }),
    );
    await asOwner(shop)
      .put(`/products/${productId}/tax-category`, { categoryId: exemptId })
      .expect(204);
    const page = await pull(shop);
    expect(page.settings.tax).toMatchObject({
      enabled: true,
      inclusive: false,
    });
    expect(
      page.settings.tax.categories.map((category) => [
        category.isDefault,
        category.rules.map(({ id, name, rateBp }) => ({ id, name, rateBp })),
      ]),
    ).toEqual([
      [true, rates],
      [false, []],
    ]);
    expect(page.settings.tax.categories[0]?.rules[0]).toMatchObject({
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
    });
    expect(
      page.changes.products.find((product) => product.id === productId),
    ).toMatchObject({ taxCategoryId: exemptId });
  });
});
