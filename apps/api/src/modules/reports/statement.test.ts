import {
  newId,
  type PublicStatement,
  type StatementFile,
  type StatementRow,
  type StatementView,
} from "@omari/core";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner, type TestShop } from "../../../test/shop";
import { readWorkbook } from "../../../test/workbook";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  giveUpStatementFile,
  makeStatementFile,
  sweepStatementFiles,
} from "./statement-file.usecase";
import { drawnFrom } from "./statement.usecase";

/*
 * The business statement: its figures against a day worked out by hand, who
 * may make, take and check one, and that what its number confirms can never
 * differ from the paper.
 */
// A row at a time, so that a section is always more than one reading.
vi.mock("../../platform/page-size", async (original) => ({
  ...(await original<typeof import("../../platform/page-size")>()),
  FILE_PAGE: 1,
}));
vi.mock("@omari/core", async (original) => ({
  ...(await original<typeof import("@omari/core")>()),
  STATEMENT_LINES: 20,
}));

const queued = vi.hoisted(() => vi.fn(() => Promise.resolve()));
// What the worker would be given: each test runs the job itself.
vi.mock("../../platform/jobs", async (original) => ({
  ...(await original<typeof import("../../platform/jobs")>()),
  queue: () => ({ add: queued }),
}));
beforeEach(() => {
  queued.mockClear();
});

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

const today = () => new Date().toISOString().slice(0, 10);
const day = () => ({ from: today(), to: today() });
const asDay = () => new Date(`${today()}T00:00:00.000Z`);

let counter = 0;
/** A finished sale of one thing, paid as said, written straight in. */
async function sale(
  shop: TestShop,
  tenders: {
    amount: bigint;
    failed?: bigint;
    method: "CASH" | "CREDIT" | "QR" | "USSD";
  }[],
  change: { branchId?: string; customerId?: string; note?: string } = {},
) {
  const { businessId } = shop;
  const saleId = newId();
  const number = `W-${String(++counter).padStart(6, "0")}`;
  const total = tenders.reduce((sum, one) => sum + one.amount, 0n);
  await withTenant(businessId, async (tx) => {
    const at = new Date();
    await tx.sale.create({
      data: {
        branchId: change.branchId ?? shop.branchId,
        businessDate: asDay(),
        businessId,
        completedAt: at,
        createdBy: shop.owner.membershipId,
        customerId: change.customerId ?? null,
        id: saleId,
        kind: "AMOUNT_ONLY",
        note: change.note ?? null,
        number,
        occurredAt: at,
        status: "COMPLETED",
        total,
      },
    });
    for (const { amount, failed, method } of tenders) {
      const mobile = method === "QR" || method === "USSD";
      const tenderId = newId();
      await tx.saleTender.create({
        data: {
          amount,
          businessId,
          evidenceClass: mobile ? "PROVIDER_VERIFIED" : "MERCHANT_REPORTED",
          id: tenderId,
          method,
          saleId,
          status: "CONFIRMED",
        },
      });
      if (failed) {
        const wallet = await tx.settlementAccount.findFirstOrThrow({
          where: { businessId },
        });
        await tx.paymentAttempt.create({
          data: {
            amount: failed,
            businessId,
            channel: "QR_DYNAMIC",
            failureCode: "DECLINED",
            id: newId(),
            payerMsisdn: "+233241234567",
            payerNetwork: "MTN",
            provider: "memory",
            providerPayeeCode: wallet.providerPayeeCode,
            requestReference: `omr_${newId()}`,
            settlementAccountId: wallet.id,
            status: "FAILED",
            tenderId,
          },
        });
      }
    }
  });
  return { number, saleId };
}

/**
 * Bought: ten Milo at GHS 40.00, 150.00 of it paid in cash, and a delivery
 * with no cost. Sold: 50.00 in cash; 30.00 by scan after one failed try and
 * 20.00 by short code; 100.00 on credit to Ama, who pays 40.00 back. Spent:
 * 20.00 on rent.
 */
async function traded() {
  const shop = await shopWithOwner(app);
  const { as } = shop.owner;
  const product = (
    await as
      .post(`${shop.path}/products`)
      .send({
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
  const [variant] = product.variants;
  await withTenant(shop.businessId, async (tx) => {
    for (const [cost, paid] of [
      [4000n, 15_000n],
      [null, null],
    ] as const) {
      const receiptId = newId();
      await tx.stockReceipt.create({
        data: {
          branchId: shop.branchId,
          businessId: shop.businessId,
          id: receiptId,
          paid,
          paidBy: paid ? "CASH" : null,
          receivedBy: shop.owner.membershipId,
          receivedOn: asDay(),
          reference: paid ? "WB-77" : null,
          supplier: "Kasapreko",
        },
      });
      await tx.stockReceiptLine.create({
        data: {
          baseQuantity: 10_000n,
          businessId: shop.businessId,
          cost,
          count: 10_000n,
          id: newId(),
          onHandAfter: 10_000n,
          position: 0,
          receiptId,
          sellingUnitId: variant?.units[0]?.id ?? "",
          variantId: variant?.id ?? "",
        },
      });
    }
  });
  await opsDb.settlementAccount.create({
    data: {
      businessId: shop.businessId,
      id: newId(),
      msisdn: newPhone(),
      network: "MTN",
      provider: "memory",
      providerPayeeCode: `mem_payee_${newId()}`,
      status: "ACTIVE",
    },
  });
  const customerId = newId();
  const phone = newPhone();
  await as
    .post(`${shop.path}/customers`)
    .send({ id: customerId, name: "Ama Mensah", phone })
    .expect(201);
  await sale(shop, [{ amount: 5000n, method: "CASH" }], {
    note: "At the door",
  });
  await sale(shop, [
    { amount: 3000n, failed: 3000n, method: "QR" },
    { amount: 2000n, method: "USSD" },
  ]);
  const { saleId } = await sale(shop, [{ amount: 10_000n, method: "CREDIT" }], {
    customerId,
  });
  await withTenant(shop.businessId, async (tx) => {
    for (const [type, amount] of [
      ["CHARGE", 10_000n],
      ["PAYMENT", -4000n],
    ] as const)
      await tx.creditEntry.create({
        data: {
          amount,
          businessId: shop.businessId,
          customerId,
          id: newId(),
          occurredAt: new Date(),
          saleId: type === "CHARGE" ? saleId : null,
          type,
        },
      });
  });
  const { categories } = (
    await as.get(`${shop.path}/expense-categories`).expect(200)
  ).body as { categories: { id: string; name: string }[] };
  await as
    .post(`${shop.path}/expenses`)
    .send({
      amount: "2000",
      branchId: shop.branchId,
      categoryId: categories.find(({ name }) => name === "Rent")?.id ?? "",
      id: newId(),
      note: null,
      spentOn: today(),
    })
    .expect(201);
  return { ...shop, phone };
}

const make = async (shop: TestShop, body: object = day()) =>
  (await shop.owner.as.post(`${shop.path}/statements`).send(body).expect(201))
    .body as StatementView;
type Format = "PDF" | "XLSX";
const ask = (shop: TestShop, id: string, format: Format = "PDF") =>
  shop.owner.as.post(`${shop.path}/statements/${id}/files`).send({ format });
/** Asks for a file, and has the worker make it. */
async function fileOf(shop: TestShop, id: string, format: Format = "PDF") {
  const asked = (await ask(shop, id, format).expect(202)).body as StatementFile;
  if (asked.status === "QUEUED")
    await makeStatementFile({ businessId: shop.businessId, id: asked.id });
  return (
    await shop.owner.as
      .get(`${shop.path}/statements/${id}/files/${asked.id}`)
      .expect(200)
  ).body as StatementFile;
}
const download = (path: string | null) =>
  request(app)
    .get(`/v1${path ?? ""}`)
    .buffer(true)
    .parse((res, done) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("end", () => {
        done(null, Buffer.concat(parts));
      });
    });
/** What the paper is drawn from. */
const drawn = (shop: TestShop, id: string) =>
  withTenant(shop.businessId, (tx) => drawnFrom(tx, { id }));

describe("the figures of a statement", () => {
  it("equal a day worked out by hand, and never add the shop's word to the provider's", async () => {
    const shop = await traded();
    const made = await make(shop);
    expect(made.summary).toEqual({
      credit: {
        given: "10000",
        owed: "6000",
        paidBack: "4000",
        returned: "0",
        writtenOff: "0",
      },
      expenses: { amount: "2000", count: 1 },
      failed: { amount: "3000", count: 1 },
      purchases: { amount: "40000", count: 2, paid: "15000", unpriced: 1 },
      received: {
        confirmed: { amount: "5000", count: 2 },
        recorded: { amount: "9000", count: 2 },
        ways: [
          { amount: "5000", count: 2, how: "Mobile money", verified: true },
          { amount: "5000", count: 1, how: "Cash", verified: false },
          {
            amount: "4000",
            count: 1,
            how: "Paid to the shop, for credit",
            verified: false,
          },
        ],
      },
      returns: { amount: "0", count: 0, moneyBack: "0" },
      sales: { amount: "20000", count: 3, onCredit: "10000", tax: "0" },
    });
    expect(made).toMatchObject({ covers: null, verified: true });
    expect(made.checkUrl).toMatch(/\/s\/[0-9A-HJKMNP-TV-Z]{12}$/);

    const paper = await drawn(shop, made.id);
    expect(paper.days).toBeNull();
    const { lines } = paper;
    expect(lines?.purchases.map((one) => [one.how, one.amount])).toEqual(
      expect.arrayContaining([
        ["Cash 150.00", "40000"],
        [null, null],
      ]),
    );
    expect(lines?.purchases[0]).toMatchObject({
      what: "Milo 400g",
      who: "Kasapreko",
    });
    expect(lines?.sales.map(({ what }) => what)).toContain("At the door");
    expect(lines?.failed).toEqual([
      expect.objectContaining({
        amount: "3000",
        how: "MTN",
        reference: "Declined",
      }),
    ]);
    // Every section's lines add up to the figure its number confirms.
    const add = (section: keyof NonNullable<typeof lines>) =>
      (lines?.[section] ?? [])
        .reduce((sum, one) => sum + BigInt(one.amount ?? 0), 0n)
        .toString();
    expect(add("sales")).toBe("20000");
    expect(add("received")).toBe("14000");
    expect(add("purchases")).toBe("40000");
    expect(add("credit")).toBe("6000");
    // Names, but nobody's number.
    expect(JSON.stringify(paper)).toContain("Ama Mensah");
    expect(JSON.stringify(paper)).not.toContain(shop.phone);
    expect(JSON.stringify(paper)).not.toContain("241234567");
  });

  it("come by the day when there are too many lines, and in full in Excel", async () => {
    const shop = await traded();
    for (let n = 0; n < 12; n++)
      await sale(shop, [{ amount: 100n, method: "CASH" }]);
    const made = await make(shop);
    const paper = await drawn(shop, made.id);
    expect(paper.lines).toBeNull();
    expect(paper.days).toEqual([
      {
        confirmed: "5000",
        day: today(),
        expenses: "2000",
        failed: "3000",
        purchases: "40000",
        recorded: "10200",
        returns: "0",
        sales: "21200",
      },
    ]);

    const { path, status } = await fileOf(shop, made.id, "XLSX");
    expect(status).toBe("READY");
    const file = await download(path).expect(200);
    expect(file.headers["content-disposition"]).toMatch(/statement-.*\.xlsx/);
    const sheets = readWorkbook(file.body as Buffer);
    expect(Object.keys(sheets)).toEqual([
      "Summary",
      "Purchases",
      "Sales",
      "Payments received",
      "Payments that failed",
      "Returns",
      "Expenses",
      "Credit",
    ]);
    expect(sheets.Sales).toHaveLength(1 + 15);
    expect(sheets.Summary).toContainEqual([
      "Payments received, confirmed by mobile money",
      "2",
      "50.00",
    ]);
  });
});

describe("a statement's number", () => {
  it("confirms the business, the days and the figures, and nothing of a customer", async () => {
    const shop = await traded();
    const made = await make(shop);
    const typed = `${made.number.slice(0, 4)}-${made.number.slice(4)}`;
    const checked = (
      await request(app)
        .get(`/v1/statements/${typed.toLowerCase()}`)
        .expect(200)
    ).body as PublicStatement;
    expect(checked).toEqual({
      business: made.business,
      covers: null,
      from: made.from,
      issuedAt: made.issuedAt,
      number: made.number,
      summary: made.summary,
      to: made.to,
      verified: true,
    });
    expect(JSON.stringify(checked)).not.toContain("Ama");
    await request(app).get("/v1/statements/0000-0000-0000").expect(404);
    await request(app).get("/v1/statements/nothing").expect(404);
  });

  it("goes on confirming what was handed over, and no file is made once the records differ", async () => {
    const shop = await traded();
    const made = await make(shop);
    // Rung up after it was made: not in it, and no reason to refuse it.
    await sale(shop, [{ amount: 700n, method: "CASH" }]);
    const file = await fileOf(shop, made.id);
    const pdf = await download(file.path).expect(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    // A record that was in it is taken away.
    await withTenant(shop.businessId, (tx) =>
      tx.expense.updateMany({
        data: {
          deletedAt: new Date(),
          deletedBy: shop.owner.membershipId,
          deleteReason: "Entered twice",
        },
        where: { businessId: shop.businessId },
      }),
    );
    expect(await fileOf(shop, made.id, "XLSX")).toMatchObject({
      error: "STATEMENT_CHANGED",
      path: null,
      status: "FAILED",
    });
    // The one already made still says what its number confirms.
    await download((await fileOf(shop, made.id)).path).expect(200);
    const checked = await request(app)
      .get(`/v1/statements/${made.number}`)
      .expect(200);
    expect((checked.body as PublicStatement).summary).toEqual(made.summary);
  });

  it("can be changed or removed by nobody", async () => {
    const shop = await traded();
    const { id } = await make(shop);
    const where = { businessId_id: { businessId: shop.businessId, id } };
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.businessStatement.update({ data: { verified: false }, where }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.businessStatement.delete({ where }),
      ),
    ).rejects.toThrow();
  });
});

describe("a statement's file", () => {
  it("is made once, however often it is asked for", async () => {
    const shop = await traded();
    const { id } = await make(shop);
    const all = await Promise.all([
      ask(shop, id),
      ask(shop, id),
      ask(shop, id),
    ]);
    const files = all.map(({ body }) => body as StatementFile);
    expect(new Set(files.map((one) => one.id)).size).toBe(1);
    expect(files[0]).toMatchObject({ path: null, status: "QUEUED" });
    expect(queued).toHaveBeenCalledTimes(1);
    const ready = await fileOf(shop, id);
    expect(ready.id).toBe(files[0]?.id);
    // A job that comes twice makes nothing the second time.
    const job = { businessId: shop.businessId, id: ready.id };
    expect(await makeStatementFile(job)).toBeNull();
    // The other format is a file of its own.
    expect((await fileOf(shop, id, "XLSX")).id).not.toBe(ready.id);
  });

  it("can be asked for again after its last try failed", async () => {
    const shop = await traded();
    const { id } = await make(shop);
    const first = (await ask(shop, id)).body as StatementFile;
    await giveUpStatementFile({ businessId: shop.businessId, id: first.id });
    const read = await shop.owner.as.get(
      `${shop.path}/statements/${id}/files/${first.id}`,
    );
    expect(read.body).toMatchObject({ error: "INTERNAL", status: "FAILED" });
    const again = await fileOf(shop, id);
    expect(again).toMatchObject({ status: "READY" });
    expect(again.id).not.toBe(first.id);
  });

  it("says so when it could not be given to the worker", async () => {
    const shop = await traded();
    const { id } = await make(shop);
    queued.mockRejectedValueOnce(new Error("redis is away"));
    await ask(shop, id).expect(500);
    expect(await fileOf(shop, id)).toMatchObject({ status: "READY" });
  });

  it("is gone after a day, and made again when asked for", async () => {
    const shop = await traded();
    const { id } = await make(shop);
    const file = await fileOf(shop, id);
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`UPDATE statement_file SET created_at = now() - interval '25 hours' WHERE id = ${file.id}::uuid`;
    });
    expect(await sweepStatementFiles()).toBeGreaterThan(0);
    await download(file.path).expect(404);
    expect((await fileOf(shop, id)).id).not.toBe(file.id);
  });
});

describe("who may make and take a statement", () => {
  it("is whoever sees the money, for the branches they work in", async () => {
    const shop = await traded();
    const whole = await make(shop);
    const second = newId();
    await opsDb.branch.create({
      data: { businessId: shop.businessId, id: second, name: "Osu" },
    });
    await sale(shop, [{ amount: 900n, method: "CASH" }], { branchId: second });
    const other = await make(shop, { ...day(), branchId: second });
    expect(other).toMatchObject({
      covers: "Osu",
      summary: { credit: null, sales: { amount: "900", count: 1 } },
    });
    // Money paid back belongs to no branch.
    expect(other.summary.received.recorded).toEqual({
      amount: "900",
      count: 1,
    });

    for (const role of ["CASHIER", "STOCK_KEEPER"] as const) {
      const member = await shop.join(role);
      await member.as.post(`${shop.path}/statements`).send(day()).expect(403);
      await member.as.get(`${shop.path}/statements`).expect(403);
      await member.as.get(`${shop.path}/statements/${whole.id}`).expect(403);
    }
    const manager = await shop.join("MANAGER", { branchIds: [second] });
    await manager.as
      .post(`${shop.path}/statements`)
      .send({ ...day(), branchId: shop.branchId })
      .expect(403);
    // With no branch named, theirs: never the whole business.
    const mine = (
      await manager.as.post(`${shop.path}/statements`).send(day()).expect(201)
    ).body as StatementView;
    expect(mine).toMatchObject({
      covers: "Osu",
      summary: { sales: { amount: "900" } },
    });
    const listed = (await manager.as.get(`${shop.path}/statements`).expect(200))
      .body as { statements: StatementRow[] };
    expect(listed.statements.map(({ id }) => id)).toEqual([mine.id, other.id]);
    await manager.as.get(`${shop.path}/statements/${whole.id}`).expect(404);
    await manager.as
      .post(`${shop.path}/statements/${whole.id}/files`)
      .send({ format: "PDF" })
      .expect(404);
  });

  it("is never another business, and a link stops with what its holder may see", async () => {
    const shop = await traded();
    const made = await make(shop);
    const stranger = await shopWithOwner(app);
    const { as } = stranger.owner;
    await as.get(`${stranger.path}/statements/${made.id}`).expect(404);
    await as
      .post(`${stranger.path}/statements/${made.id}/files`)
      .send({ format: "XLSX" })
      .expect(404);
    await as.get(`${shop.path}/statements/${made.id}`).expect(404);
    await as
      .post(`${stranger.path}/statements`)
      .send({ ...day(), branchId: shop.branchId })
      .expect(404);

    const file = await fileOf(shop, made.id);
    await as
      .get(`${stranger.path}/statements/${made.id}/files/${file.id}`)
      .expect(404);
    await download(`${file.path ?? ""}x`).expect(404);
    // Someone who may no longer see the money cannot open an old link.
    const manager = await shop.join("MANAGER");
    const theirs = (
      await manager.as
        .post(`${shop.path}/statements/${made.id}/files`)
        .send({ format: "PDF" })
        .expect(202)
    ).body as StatementFile;
    await download(theirs.path).expect(200);
    await opsDb.membership.update({
      data: { role: "CASHIER" },
      where: {
        businessId_id: {
          businessId: shop.businessId,
          id: manager.membershipId,
        },
      },
    });
    await download(theirs.path).expect(403);
  });

  it("is refused for days still to come, in the wrong order, or past a year", async () => {
    const shop = await shopWithOwner(app);
    const tomorrow = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 10);
    for (const body of [
      { from: today(), to: tomorrow },
      { from: today(), to: "2020-01-01" },
      { from: "2024-01-01", to: "2025-06-01" },
    ])
      await shop.owner.as
        .post(`${shop.path}/statements`)
        .send(body)
        .expect(400);
    // A business with nothing yet still gets one, of nothing.
    const empty = await make(shop);
    expect(empty.summary.sales.count).toBe(0);
    expect((await fileOf(shop, empty.id)).status).toBe("READY");
  });
});
