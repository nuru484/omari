import {
  type DaySummary,
  newId,
  type OverrideGiven,
  type SaleReceiptView,
  type SaleRecord2Wire,
  type SaleRow,
  type SaleView,
  type SyncOpResult,
} from "@omari/core";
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

/** A shop with one product sold by the piece, and a phone each for its owner and a cashier. */
async function counter() {
  const shop = await shopWithOwner(app);
  const cashier = await shop.join("CASHIER");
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
            ],
          },
        ],
      })
      .expect(201)
  ).body as { variants: { id: string; units: { id: string }[] }[] };
  const variantId = product.variants[0]?.id ?? "";
  const unitId = product.variants[0]?.units[0]?.id ?? "";
  // A hundred pieces in stock, at GHS 35.00 each.
  await shop.owner.as
    .post(`${shop.path}/stock/receipts`, {
      branchId: shop.branchId,
      id: newId(),
      lines: [{ cost: "3500", count: "100000", id: newId(), unitId }],
      note: null,
      supplier: null,
    })
    .expect(201);
  for (const who of [shop.owner, cashier])
    await who.as
      .post(`${shop.path}/devices`, { branchId: shop.branchId, name: "Phone" })
      .expect(201);
  return { cashier, shop, unitId, variantId };
}
type Counter = Awaited<ReturnType<typeof counter>>;

let number = 0;
let seq = 0;
/** Sells Milo from someone's phone: two pieces unless told otherwise. */
async function sell(
  at: Counter,
  who: TestMember,
  change: Partial<SaleRecord2Wire> & { discount?: string } = {},
): Promise<SaleRecord2Wire> {
  const { discount = "0", ...rest } = change;
  const total = String(9000 - Number(discount));
  const record: SaleRecord2Wire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "2000",
        discount,
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: "Milo 400g, piece",
        unitId: at.unitId,
        unitPrice: "4500",
        variantId: at.variantId,
      },
    ],
    note: null,
    number: `T${String(++number).padStart(3, "0")}-000001`.slice(0, 11),
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: total, id: newId(), method: "CASH", reference: null }],
    total,
    ...rest,
  } satisfies SaleRecord2Wire;
  const pushed = await who.as
    .post("/sync/push", {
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
    .expect(200);
  expect((pushed.body as { results: SyncOpResult[] }).results[0]).toMatchObject(
    { status: "APPLIED" },
  );
  return record;
}

const list = async (who: TestMember, shop: TestShop, query = "") =>
  (
    (await who.as.get(`${shop.path}/sales${query}`).expect(200)).body as {
      sales: SaleRow[];
    }
  ).sales;

describe("reading sales", () => {
  it("shows a manager every sale and a seller their own, newest first", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const first = await sell(at, shop.owner);
    const second = await sell(at, cashier, { discount: "1000" });

    const all = await list(shop.owner, shop);
    expect(
      all.map((row) => [row.id, row.seller, row.total, row.flags]),
    ).toEqual([
      [second.saleId, "cashier", "8000", ["DISCOUNT_UNAPPROVED"]],
      [first.saleId, "Adwoa", "9000", []],
    ]);
    expect(all[0]).toMatchObject({
      branchId: shop.branchId,
      customer: null,
      kind: "BASKET",
      methods: ["CASH"],
      status: "COMPLETED",
    });
    expect((await list(cashier, shop)).map((row) => row.id)).toEqual([
      second.saleId,
    ]);
    expect(
      (await list(shop.owner, shop, "?flagged=1")).map((row) => row.id),
    ).toEqual([second.saleId]);
    const today = new Date().toISOString().slice(0, 10);
    expect(await list(shop.owner, shop, `?date=${today}`)).toHaveLength(2);
    expect(await list(shop.owner, shop, "?date=2020-01-01")).toEqual([]);
    await shop.owner.as.get(`${shop.path}/sales?date=yesterday`).expect(400);
    expect(await list(shop.owner, shop, "?method=CASH")).toHaveLength(2);
    expect(await list(shop.owner, shop, "?method=CREDIT")).toEqual([]);
    await shop.owner.as.get(`${shop.path}/sales?method=CHEQUE`).expect(400);
  });

  it("shows a sale whole, with what it cost only to who may see cost", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const record = await sell(at, cashier);
    const path = `${shop.path}/sales/${record.saleId}`;

    const asOwner = (await shop.owner.as.get(path).expect(200))
      .body as SaleView;
    expect(asOwner).toMatchObject({
      id: record.saleId,
      note: null,
      number: record.number,
      total: "9000",
    });
    expect(asOwner.lines).toEqual([
      {
        costSnapshot: "3500000",
        count: "2000",
        discount: "0",
        id: record.lines[0]?.id,
        lineTotal: "9000",
        name: "Milo 400g, piece",
        returned: "0",
        unitPrice: "4500",
      },
    ]);
    expect(asOwner.tenders).toMatchObject([
      { amount: "9000", method: "CASH", status: "CONFIRMED", verified: false },
    ]);
    expect(asOwner.receiptPath).toMatch(/^\/r\/[0-9A-Za-z]{22}$/);

    const asCashier = await cashier.as.get(path).expect(200);
    expect(asCashier.text).not.toContain("costSnapshot");
    // A seller does not open a colleague's sale.
    const owners = await sell(at, shop.owner);
    await cashier.as.get(`${shop.path}/sales/${owners.saleId}`).expect(404);
    await shop.owner.as.get(`${shop.path}/sales/${newId()}`).expect(404);
  });

  it("sums a day: how many, how much, how it was paid, what was taken off", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const ama = (
      await shop.owner.as
        .post(`${shop.path}/customers`, {
          id: newId(),
          name: "Ama Mensah",
          phone: "0241234567",
        })
        .expect(201)
    ).body as { customer: { id: string } };
    await sell(at, shop.owner);
    await sell(at, cashier, { discount: "1000" });
    await sell(at, shop.owner, {
      customerId: ama.customer.id,
      tenders: [
        { amount: "5000", id: newId(), method: "CASH", reference: null },
        { amount: "4000", id: newId(), method: "CREDIT", reference: null },
      ],
    });

    const day = (
      await shop.owner.as.get(`${shop.path}/sales/summary`).expect(200)
    ).body as DaySummary;
    expect(day).toEqual({
      byMethod: [
        { amount: "22000", method: "CASH", sales: 3 },
        { amount: "4000", method: "CREDIT", sales: 1 },
      ],
      date: new Date().toISOString().slice(0, 10),
      discount: "1000",
      flagged: 1,
      returned: { amount: "0", returns: 0 },
      sales: 3,
      total: "26000",
    });
    // A seller's day is their own.
    const mine = (
      await cashier.as.get(`${shop.path}/sales/summary`).expect(200)
    ).body as DaySummary;
    expect(mine).toMatchObject({ sales: 1, total: "8000" });
    const empty = (
      await shop.owner.as
        .get(`${shop.path}/sales/summary?date=2020-01-01`)
        .expect(200)
    ).body as DaySummary;
    expect(empty).toMatchObject({ byMethod: [], sales: 0, total: "0" });
  });

  it("is for those who sell, in their own business", async () => {
    const at = await counter();
    const { shop } = at;
    const keeper = await shop.join("STOCK_KEEPER");
    const other = await shopWithOwner(app);
    const record = await sell(at, shop.owner);

    for (const path of ["", "/summary", `/${record.saleId}`]) {
      expect(
        code(await keeper.as.get(`${shop.path}/sales${path}`).expect(403)),
      ).toBe("FORBIDDEN");
      await other.owner.as.get(`${shop.path}/sales${path}`).expect(404);
    }
    expect(await list(other.owner, other)).toEqual([]);
    await other.owner.as
      .get(`${other.path}/sales/${record.saleId}`)
      .expect(404);
  });
});

describe("a sale's receipt", () => {
  it("opens for anyone holding its link, and shows only part of the buyer's number", async () => {
    const at = await counter();
    const { shop } = at;
    const ama = (
      await shop.owner.as
        .post(`${shop.path}/customers`, {
          id: newId(),
          name: "Ama Mensah",
          phone: "0241234567",
        })
        .expect(201)
    ).body as { customer: { id: string } };
    // The phone made the token, so the link existed before the sale synced.
    const token = "Ab3dEf6hIj9kLm2nOp5qRs".slice(0, 16) + newId().slice(-6);
    const record = await sell(at, shop.owner, {
      customerId: ama.customer.id,
      receiptToken: token,
    });

    const opened = await caller(app).get(`/receipts/${token}`).expect(200);
    expect(opened.body as SaleReceiptView).toEqual({
      branch: "Main shop",
      brand: { contactPhone: null, logoUrl: null, tagline: null },
      business: "Adwoa's Provisions",
      footer: null,
      lines: [{ count: "2000", lineTotal: "9000", name: "Milo 400g, piece" }],
      number: record.number,
      occurredAt: expect.any(String) as string,
      phone: "024 *** 4567",
      tax: null,
      tenders: [{ amount: "9000", method: "CASH", verified: false }],
      tin: null,
      total: "9000",
    });
    expect(opened.text).not.toContain("Ama");
    expect(opened.text).not.toContain("241234567");

    await caller(app)
      .get(`/receipts/${"0".repeat(22)}`)
      .expect(404);
    await caller(app).get("/receipts/short").expect(400);
  });
});

describe("a manager's approval at the counter", () => {
  it("is given for the right PIN, to one seller, for one sale", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    await shop.owner.as.put(`${shop.path}/pin`, { pin: "719203" }).expect(204);
    await cashier.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);

    // The cashier's own PIN approves nothing: they are not a manager.
    expect(
      code(
        await cashier.as
          .post("/sales/overrides", { pin: "482915" })
          .expect(403),
      ),
    ).toBe("FORBIDDEN");
    const given = (
      await cashier.as.post("/sales/overrides", { pin: "719203" }).expect(201)
    ).body as OverrideGiven;
    expect(given.by).toBe("Adwoa");

    const record = await sell(at, cashier, {
      discount: "1000",
      overrideId: given.overrideId,
    });
    const sale = (
      await shop.owner.as.get(`${shop.path}/sales/${record.saleId}`).expect(200)
    ).body as SaleView;
    expect(sale.flags).toEqual([]);
    expect(
      await opsDb.auditEvent.count({
        where: {
          action: { in: ["sale.override_given", "sale.override_refused"] },
          businessId: shop.businessId,
        },
      }),
    ).toBe(2);
  });

  it("stops a phone guessing: five wrong PINs and it must wait", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    await shop.owner.as.put(`${shop.path}/pin`, { pin: "719203" }).expect(204);
    const guess = (pin: string) => cashier.as.post("/sales/overrides", { pin });

    for (const pin of ["100001", "100002", "100003", "100004", "100005"])
      expect(code(await guess(pin).expect(403))).toBe("FORBIDDEN");
    // Even the right PIN waits now.
    expect(code(await guess("719203").expect(429))).toBe("RATE_LIMITED");
    await guess("12").expect(400);
  });

  it("counts wrong PINs sent all at once, and looks at no more than five", async () => {
    const { cashier } = await counter();
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, at) =>
        cashier.as.post("/sales/overrides", { pin: String(200_001 + at) }),
      ),
    );
    expect(answers.filter(({ status }) => status === 403)).toHaveLength(5);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(7);
    await caller(app).post("/sales/overrides", { pin: "719203" }).expect(401);
  });
});
