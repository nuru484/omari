import {
  Cost,
  type CreditReport,
  type CustomersReport,
  type DailyReport,
  type ExceptionsReport,
  Money,
  newId,
  type PaymentsReport,
  type ProductsReport,
  type ProfitReport,
  Quantity,
  type SaleRecord2Wire,
  type SalesReport,
  type StaffReport,
  type StockReport,
  type SyncOpResult,
  taxOf,
  taxPartToWire,
  type TaxReport,
  type TaxSettingsView,
} from "@omari/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  dirtyFromEvent,
  markDirty,
  recomputeRollups,
  ROLLUP_EVENTS,
} from "./rollups";

/*
 * Reports (design 7.24, build plan 7.4): on a seeded scenario every
 * report equals what the sales, returns, expenses and credit come to,
 * worked out by hand; and each role opens only what it may, for its own
 * branches.
 */
// A row at a time, so that a file is always more than one reading.
vi.mock("../../platform/page-size", async (original) => ({
  ...(await original<typeof import("../../platform/page-size")>()),
  FILE_PAGE: 1,
}));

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

const DAY_MS = 86_400_000;
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const today = () => dayOf(new Date());
const yesterday = () => dayOf(new Date(Date.now() - DAY_MS));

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

let counter = 0;
let seq = 0;
/** A sale pushed as the phone sends it. */
async function push(shop: DemoShop, record: object, occurredAt = new Date()) {
  const [result] = (
    (
      await request(app)
        .post("/v1/sync/push")
        .set("Authorization", `Bearer ${shop.deviceToken}`)
        .send({
          ops: [
            {
              occurredAt: occurredAt.toISOString(),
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
  ).results;
  expect(result).toMatchObject({ status: "APPLIED" });
}
const cash = (amount: number | string) => ({
  amount: String(amount),
  id: newId(),
  method: "CASH",
  reference: null,
});
/** So many Milo at GHS 45.00, less a discount, with its line's id. */
function milo(
  shop: DemoShop,
  pieces: number,
  discount = 0,
  change: object = {},
) {
  const lineTotal = pieces * 4500 - discount;
  const lineId = newId();
  const record = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount: String(discount),
        factor: "1000",
        id: lineId,
        lineTotal: String(lineTotal),
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `K7-${String(500_000 + ++counter)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [cash(lineTotal)],
    total: String(lineTotal),
    ...change,
  } as SaleRecord2Wire;
  return { lineId, record };
}

const delivered = new Set<string>();
/** Delivers the business's events to the consumer that marks days, then works the days out. */
async function settle(shop: { businessId: string }) {
  const events = await opsDb.outboxEvent.findMany({
    orderBy: { id: "asc" },
    where: {
      businessId: shop.businessId,
      id: { notIn: [...delivered] },
      type: { in: [...ROLLUP_EVENTS] },
    },
  });
  for (const event of events) {
    delivered.add(event.id);
    await dirtyFromEvent({
      aggregateId: event.aggregateId,
      businessId: event.businessId,
      payload: event.payload,
      type: event.type,
    });
  }
  await recomputeRollups(50, shop);
}

const report = async <T>(
  shop: DemoShop,
  name: string,
  from = yesterday(),
  to = today(),
) =>
  (
    await asOwner(shop)
      .get(`/reports/${name}?from=${from}&to=${to}`)
      .expect(200)
  ).body as T;

/**
 * The scenario. Yesterday, made offline: one Milo for cash. Today: two
 * for cash; three with GHS 5.00 off, 30.00 in cash and 100.00 on credit
 * to Ama; GHS 25.00 with no products named; one of the two brought back
 * for 45.00; GHS 20.00 spent on rent, and an expense deleted; Ama pays
 * 40.00 of what she owes in cash.
 */
async function seeded() {
  const shop = await createDemoShop(opsDb, { onHand: 100_000n });
  const owner = asOwner(shop);
  const customerId = newId();
  await owner
    .post("/customers", {
      id: customerId,
      name: "Ama Mensah",
      phone: newPhone(),
    })
    .expect(201);
  await push(shop, milo(shop, 1).record, new Date(Date.now() - DAY_MS));
  const two = milo(shop, 2);
  await push(shop, two.record);
  await push(
    shop,
    milo(shop, 3, 500, {
      customerId,
      tenders: [cash(3000), { ...cash(10_000), method: "CREDIT" }],
    }).record,
  );
  await push(shop, {
    ...milo(shop, 1).record,
    kind: "AMOUNT_ONLY",
    lines: [],
    note: "Paid at the door",
    tenders: [cash(2500)],
    total: "2500",
  });
  await owner
    .post(`/sales/${two.record.saleId}/returns`, {
      id: newId(),
      lines: [
        {
          count: "1000",
          id: newId(),
          ingredientsBack: false,
          restock: true,
          saleLineId: two.lineId,
        },
      ],
      note: null,
      overrideId: null,
      reason: "CHANGED_MIND",
      refunds: [{ amount: "4500", id: newId(), method: "CASH" }],
    })
    .expect(201);
  const categories = (
    (await owner.get("/expense-categories").expect(200)).body as {
      categories: { id: string; name: string }[];
    }
  ).categories;
  const rent = categories.find((category) => category.name === "Rent");
  const expense = (amount: string) => ({
    amount,
    branchId: shop.branchId,
    categoryId: rent?.id ?? "",
    id: newId(),
    note: null,
    spentOn: today(),
  });
  await owner.post("/expenses", expense("2000")).expect(201);
  const mistake = expense("99900");
  await owner.post("/expenses", mistake).expect(201);
  await owner
    .post(`/expenses/${mistake.id}/delete`, { reason: "Entered twice" })
    .expect(200);
  await owner
    .post(`/customers/${customerId}/payments`, {
      amount: "4000",
      id: newId(),
      note: null,
    })
    .expect(201);
  await settle(shop);
  // What the goods cost, from the lines themselves.
  const lines = await withTenant(shop.businessId, (tx) =>
    tx.saleLine.findMany({ where: { businessId: shop.businessId } }),
  );
  const cost = lines.reduce(
    (sum, line) =>
      sum +
      (line.costSnapshot === null
        ? 0n
        : Cost.value(Cost.of(line.costSnapshot), Quantity.of(line.quantity))),
    0n,
  );
  const costed = lines
    .filter((line) => line.costSnapshot !== null)
    .reduce((sum, line) => sum + line.lineTotal, 0n);
  return { cost, costed, shop };
}

/** A workbook's cells by sheet, read by a program that is not ours. */
function readWorkbook(file: Buffer): Record<string, string[][]> {
  const at = join(mkdtempSync(join(tmpdir(), "omari-")), "history.xlsx");
  writeFileSync(at, file);
  const script = `
import json, sys, zipfile, xml.etree.ElementTree as X
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
for n in z.namelist(): X.fromstring(z.read(n))
N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
names = [s.get("name") for s in X.fromstring(z.read("xl/workbook.xml")).iter(N + "sheet")]
print(json.dumps({name: [["".join(c.itertext()) for c in row] for row in X.fromstring(z.read(f"xl/worksheets/sheet{i + 1}.xml")).iter(N + "row")] for i, name in enumerate(names)}))`;
  return JSON.parse(
    execFileSync("python3", ["-I", "-c", script, at], { encoding: "utf8" }),
  ) as Record<string, string[][]>;
}

describe("the reports of a seeded two days", () => {
  it("come out as an Excel file with every sale and payment, which another program reads", async () => {
    const { shop } = await seeded();
    const owner = asOwner(shop);
    const days = { from: yesterday(), to: today() };
    const { path: link } = (
      await owner.post("/sales-history", days).expect(200)
    ).body as { path: string };
    const file = await request(app)
      .get(`/v1${link}`)
      .buffer(true)
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on("data", (part: Buffer) => parts.push(part));
        res.on("end", () => {
          done(null, Buffer.concat(parts));
        });
      })
      .expect(200);
    expect(file.headers["content-disposition"]).toContain(".xlsx");
    const sheets = readWorkbook(file.body as Buffer);

    expect(Object.keys(sheets)).toEqual([
      "Summary",
      "Sales",
      "Items sold",
      "Money received",
    ]);
    // Sold 290.00: 190.00 in cash and 100.00 on credit, of which 40.00 came
    // back; 45.00 was given back. So 185.00 was received.
    expect(sheets.Summary?.at(-1)).toEqual([
      "Total",
      "4",
      "290.00",
      "190.00",
      "0.00",
      "0.00",
      "100.00",
      "40.00",
      "45.00",
      "185.00",
    ]);
    expect(sheets.Sales).toHaveLength(5);
    expect(sheets.Sales?.map((row) => row[2])).toContain("Paid at the door");
    // Customers' numbers leave only by the owner's own export.
    expect(JSON.stringify(sheets)).toContain("Ama Mensah");
    // The seller, who has set no name, is the one number in the file.
    const sellers = new Set(sheets.Sales?.slice(1).map((row) => row[4]));
    expect(sellers.size).toBe(1);
    expect(
      Object.values(sheets)
        .flat(2)
        .filter((text) => /^(\+233|0)[\d ]{9,}$/.test(text))
        .filter((text) => !sellers.has(text)),
    ).toEqual([]);
    expect(sheets["Items sold"]).toHaveLength(4);
    const received = sheets["Money received"] ?? [];
    expect(
      received
        .slice(1)
        .map((row) => row[6])
        .sort(),
    ).toEqual(["-45.00", "25.00", "30.00", "40.00", "45.00", "90.00"].sort());
    expect(new Set(received.slice(1).map((row) => row[5]))).toEqual(
      new Set(["Recorded by the shop"]),
    );

    // The link is one business's and ends; a cashier gets none.
    await request(app)
      .get(`/v1${link.slice(0, -4)}aaaa`)
      .expect(404);
    const other = await shopWithOwner(app);
    const cashier = await other.join("CASHIER");
    await cashier.as.post(`${other.path}/sales-history`).send(days).expect(403);
    await other.owner.as
      .post(`${other.path}/sales-history`)
      .send({ from: today(), to: yesterday() })
      .expect(400);
  });

  it("equal what the sales, returns, expenses and credit come to", async () => {
    const { cost, costed, shop } = await seeded();
    const fresh = { unsynced: [], updating: false };

    const sales = await report<SalesReport>(shop, "sales");
    expect(sales.days).toEqual([
      {
        credit: "0",
        day: yesterday(),
        detailed: "4500",
        discount: "0",
        net: "4500",
        reported: "4500",
        returned: "0",
        sales: 1,
        total: "4500",
        verified: "0",
      },
      {
        credit: "10000",
        day: today(),
        detailed: "22000",
        discount: "500",
        net: "20000",
        reported: "14500",
        returned: "4500",
        sales: 3,
        total: "24500",
        verified: "0",
      },
    ]);
    expect(sales.totals).toEqual({
      credit: "10000",
      detailed: "26500",
      discount: "500",
      net: "24500",
      reported: "19000",
      returned: "4500",
      sales: 4,
      total: "29000",
      verified: "0",
    });
    expect(sales.state).toMatchObject(fresh);
    expect(sales.state.updatedAt).not.toBeNull();

    const daily = await report<DailyReport>(shop, "daily", today(), today());
    expect(daily).toMatchObject({
      byMethod: [
        { amount: "14500", count: 3, method: "CASH", verified: false },
        { amount: "10000", count: 1, method: "CREDIT", verified: false },
      ],
      day: today(),
      discount: "500",
      net: "20000",
      pending: { amount: "0", count: 0 },
      returned: "4500",
      returns: 1,
      sales: 3,
      tax: "0",
      total: "24500",
    });
    expect(daily.byStaff).toEqual([
      {
        discount: "500",
        name: expect.any(String) as string,
        returned: "4500",
        returns: 1,
        sales: 3,
        total: "24500",
      },
    ]);

    const staff = await report<StaffReport>(shop, "staff");
    expect(staff.rows).toMatchObject([
      {
        discount: "500",
        returned: "4500",
        returns: 1,
        sales: 4,
        total: "29000",
      },
    ]);

    const products = await report<ProductsReport>(shop, "products");
    expect(products).toMatchObject({ slow: [], sold: 1 });
    expect(products.best).toEqual([
      {
        baseUnit: expect.any(String) as string,
        cost: costed > 0n ? cost.toString() : null,
        margin: costed > 0n ? (costed - cost).toString() : null,
        name: "Milo 400g",
        quantity: "6000",
        returnedAmount: "4500",
        returnedQuantity: "1000",
        revenue: "26500",
        variantId: shop.variantId,
      },
    ]);

    const profit = await report<ProfitReport>(shop, "profit");
    expect(profit).toMatchObject({
      costOfGoods: cost.toString(),
      coverage: {
        costed: costed.toString(),
        detailed: "26500",
        sales: "29000",
      },
      expenses: "2000",
      expensesByCategory: [{ amount: "2000", name: "Rent" }],
      profit: (24_500n - cost - 2000n).toString(),
      returned: "4500",
      revenue: "24500",
      tax: "0",
      total: "29000",
    });

    const credit = await report<CreditReport>(shop, "credit");
    expect(credit).toMatchObject({
      charged: "10000",
      debtors: 1,
      owed: "6000",
      repaid: "4000",
      repaidVerified: "0",
      writtenOff: "0",
    });
    expect(credit.ageing).toEqual([
      { amount: "6000", customers: 1, label: "Up to 7 days" },
      { amount: "0", customers: 0, label: "8 to 30 days" },
      { amount: "0", customers: 0, label: "31 to 60 days" },
      { amount: "0", customers: 0, label: "More than 60 days" },
    ]);

    expect(await report<CustomersReport>(shop, "customers")).toMatchObject({
      added: 1,
      buyers: 1,
      consent: { agreed: 0, none: 1, stopped: 0 },
      repeat: 0,
      top: [{ name: "Ama Mensah", sales: 1, total: "13000" }],
      total: 1,
    });

    expect(await report<PaymentsReport>(shop, "payments")).toMatchObject({
      amount: "0",
      attempts: 0,
      failed: 0,
      fees: "0",
      net: "0",
      paidOut: "0",
      succeeded: 0,
      toPayOut: "0",
      waiting: 0,
    });

    const stock = await report<StockReport>(shop, "stock");
    expect(stock).toMatchObject({
      expiring: [],
      items: 1,
      low: [],
      negative: 0,
    });
    const moved = Object.fromEntries(
      stock.movements.map((row) => [row.type, row.count]),
    );
    // Three sales with products took stock, and one return put some back.
    expect(moved).toMatchObject({ RETURN: 1, SALE: 3 });
    expect(stock.value).toBeDefined();

    expect(await report<TaxReport>(shop, "tax")).toMatchObject({
      byRule: [],
      charged: "0",
      net: "0",
      returned: "0",
      sales: { taxed: 0, total: 4 },
    });
    expect(await report<ExceptionsReport>(shop, "exceptions")).toMatchObject({
      flagged: [],
      held: 0,
      payments: [],
    });

    // A period with nothing in it is all nothing, and says it has no figures.
    const before = dayOf(new Date(Date.now() - 40 * DAY_MS));
    const empty = await report<SalesReport>(shop, "sales", before, before);
    expect(empty).toMatchObject({
      days: [],
      state: { updatedAt: null, updating: false },
      totals: { sales: 0, total: "0" },
    });
  });

  it("say when figures are being worked out again, and which phone has not sent its sales", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    await push(shop, milo(shop, 1).record);
    await settle(shop);
    expect((await report<SalesReport>(shop, "sales")).state).toMatchObject({
      unsynced: [],
      updating: false,
    });
    await markDirty(opsDb, {
      branchId: shop.branchId,
      businessId: shop.businessId,
      day: today(),
    });
    const since = new Date(Date.now() - 3_600_000);
    await opsDb.device.update({
      data: { name: "Counter phone", oldestQueuedAt: since, queueLength: 3 },
      where: {
        businessId_id: { businessId: shop.businessId, id: shop.deviceId },
      },
    });
    expect((await report<SalesReport>(shop, "sales")).state).toMatchObject({
      unsynced: [
        {
          deviceId: shop.deviceId,
          name: "Counter phone",
          phone: "Counter phone",
          since: since.toISOString(),
        },
      ],
      updating: true,
    });
    // A period that ended before the phone fell behind is not warned about.
    const old = dayOf(new Date(Date.now() - 10 * DAY_MS));
    expect(
      (await report<SalesReport>(shop, "sales", old, old)).state.unsynced,
    ).toEqual([]);
  });

  it("show tax by rule, less what went back with a return", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    const view = (
      await asOwner(shop)
        .put("/tax", { enabled: true, inclusive: false, tin: "C0012345679" })
        .expect(200)
    ).body as TaxSettingsView;
    const rates = (view.categories[0]?.rules ?? []).map(
      ({ id, name, rateBp }) => ({ id, name, rateBp }),
    );
    // Two Milo: GHS 90.00 and 18.00 of tax on top.
    const sale = milo(shop, 2);
    const taxed = {
      ...sale.record,
      lines: sale.record.lines.map((line) => ({
        ...line,
        lineTotal: "10800",
        taxParts: taxOf(Money.of(9000n), rates, false).parts.map(taxPartToWire),
      })),
      taxInclusive: false,
      tenders: [cash(10_800)],
      total: "10800",
    };
    await push(shop, taxed);
    await push(shop, {
      ...milo(shop, 1).record,
      kind: "AMOUNT_ONLY",
      lines: [],
      note: "No tax on this one: the phone had not heard",
      tenders: [cash(2500)],
      total: "2500",
    });
    // One of the two comes back: GHS 54.00, 9.00 of it tax.
    await asOwner(shop)
      .post(`/sales/${sale.record.saleId}/returns`, {
        id: newId(),
        lines: [
          {
            count: "1000",
            id: newId(),
            ingredientsBack: false,
            restock: true,
            saleLineId: sale.lineId,
          },
        ],
        note: null,
        overrideId: null,
        reason: "CHANGED_MIND",
        refunds: [{ amount: "5400", id: newId(), method: "CASH" }],
      })
      .expect(201);
    await settle(shop);

    expect(await report<TaxReport>(shop, "tax")).toMatchObject({
      byRule: [
        {
          charged: "1350",
          name: "VAT",
          net: "675",
          rateBp: 1500,
          returned: "675",
        },
        {
          charged: "225",
          name: "GETFund Levy",
          net: "112",
          rateBp: 250,
          returned: "113",
        },
        {
          charged: "225",
          name: "NHIL",
          net: "113",
          rateBp: 250,
          returned: "112",
        },
      ],
      charged: "1800",
      net: "900",
      returned: "900",
      sales: { taxed: 1, total: 2 },
    });
    // The profit report takes the tax off what was sold.
    expect(await report<ProfitReport>(shop, "profit")).toMatchObject({
      returned: "5400",
      revenue: (13_300n - 5400n - 900n).toString(),
      tax: "900",
      total: "13300",
    });
    expect(
      (await report<ExceptionsReport>(shop, "exceptions")).flagged,
    ).toEqual([{ flag: "TAX_DIFFERS", sales: 1 }]);
  });
});

describe("who may open a report", () => {
  it("is each role for what it may see, in its own branches of its own business", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      await shop.owner.as
        .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Second" })
        .expect(201)
    ).body as { id: string };
    const at = (name: string, more = "") =>
      `${shop.path}/reports/${name}?from=${today()}&to=${today()}${more}`;

    const cashier = await shop.join("CASHIER");
    // Their own day, and nothing of anyone else's or of the money reports.
    expect((await cashier.as.get(at("daily")).expect(200)).body).toMatchObject({
      byMethod: [],
      byStaff: [],
      sales: 0,
      total: "0",
    });
    for (const name of ["sales", "profit", "stock", "staff", "credit", "tax"])
      await cashier.as.get(at(name)).expect(403);

    const keeper = await shop.join("STOCK_KEEPER");
    const kept = (await keeper.as.get(at("stock")).expect(200))
      .body as StockReport;
    // Stock, without what it is worth.
    expect(kept.value).toBeUndefined();
    expect(kept.variances.worth).toBeUndefined();
    for (const name of ["daily", "sales", "products", "payments"])
      await keeper.as.get(at(name)).expect(403);

    // A manager of one branch reads that branch, and may not name another.
    const manager = await shop.join("MANAGER", { branchIds: [second.id] });
    await manager.as.get(at("sales")).expect(200);
    await manager.as.get(at("sales", `&branchId=${second.id}`)).expect(200);
    await manager.as.get(at("sales", `&branchId=${shop.branchId}`)).expect(403);

    const other = await shopWithOwner(app);
    await other.owner.as.get(at("sales")).expect(404);

    // Taking a report out is recorded, for those who may open it.
    const taken = { format: "CSV", from: today(), to: today() };
    const exports = `${shop.path}/reports/profit/exports`;
    await shop.owner.as.post(exports, taken).expect(204);
    await cashier.as.post(exports, taken).expect(403);
    await other.owner.as.post(exports, taken).expect(404);
    await shop.owner.as.post(exports, { ...taken, format: "PDF" }).expect(400);
    const audit = await opsDb.auditEvent.findMany({
      where: { action: "report.exported", businessId: shop.businessId },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: shop.owner.personId,
      after: { format: "CSV", report: "profit" },
    });

    // A report nobody wrote, and a period that is not one, are refused.
    await shop.owner.as.get(at("everything")).expect(400);
    await shop.owner.as
      .get(`${shop.path}/reports/sales?from=${today()}&to=${yesterday()}`)
      .expect(400);
    await shop.owner.as
      .get(`${shop.path}/reports/sales?from=2020-01-01&to=${today()}`)
      .expect(400);
    await shop.owner.as.get(`${shop.path}/reports/sales`).expect(400);
  });

  it("keeps a manager of one branch to that branch's figures", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    await push(shop, milo(shop, 2).record);
    await settle(shop);
    const elsewhere = newId();
    const here = await asOwner(shop)
      .get(
        `/reports/sales?from=${today()}&to=${today()}&branchId=${shop.branchId}`,
      )
      .expect(200);
    expect((here.body as SalesReport).totals).toMatchObject({ total: "9000" });
    const there = await asOwner(shop)
      .get(`/reports/sales?from=${today()}&to=${today()}&branchId=${elsewhere}`)
      .expect(200);
    expect((there.body as SalesReport).totals).toMatchObject({ total: "0" });
  });
});
