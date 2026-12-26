import { randomInt } from "node:crypto";
import {
  newId,
  type PullPage,
  type SaleRecordWire,
  type SyncOpResult,
  type SyncOpWire,
  usualAccess,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

// Exercises apply-ops and record-sale through the HTTP boundary.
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

let counter = 0;
function saleOp(
  shop: DemoShop,
  change: Partial<SaleRecordWire> = {},
  quantity = "2000",
): SyncOpWire & { payload: SaleRecordWire } {
  counter++;
  const lineTotal = String((4500n * BigInt(quantity)) / 1000n);
  return {
    opId: newId(),
    seq: counter,
    type: "sale.record",
    schemaVersion: 1,
    occurredAt: new Date().toISOString(),
    payload: {
      saleId: newId(),
      number: `K7-${String(counter).padStart(6, "0")}`,
      lines: [
        {
          id: newId(),
          variantId: shop.variantId,
          name: "Milo 400g",
          quantity,
          unitPrice: "4500",
          lineTotal,
        },
      ],
      tenders: [{ id: newId(), method: "CASH", amount: lineTotal }],
      total: lineTotal,
      ...change,
    },
  };
}

/** Adds a colleague to the shop, as omari_ops, and returns their membership id. */
async function addMember(
  shop: DemoShop,
  role: "CASHIER" | "MANAGER" | "STOCK_KEEPER",
  data: {
    allBranches?: boolean;
    pinSalt?: string;
    pinVerifier?: string;
    status?: "SUSPENDED";
  } = {},
): Promise<string> {
  const id = newId();
  const personId = newId();
  await appDb.person.create({
    data: {
      id: personId,
      phone: `+2333${String(randomInt(10 ** 8)).padStart(8, "0")}`,
    },
  });
  await opsDb.membership.create({
    data: {
      businessId: shop.businessId,
      id,
      name: role.toLowerCase(),
      personId,
      role,
      ...data,
    },
  });
  return id;
}

const push = (shop: DemoShop, ops: unknown[]) =>
  request(app)
    .post("/v1/sync/push")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .send({ ops });

const onHand = (shop: DemoShop) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findUniqueOrThrow({
      where: {
        businessId_branchId_variantId: {
          branchId: shop.branchId,
          businessId: shop.businessId,
          variantId: shop.variantId,
        },
      },
    });
    return position.onHand;
  });

describe("POST /v1/sync/push", () => {
  it("records a cash sale: the sale, its line, its tender, a movement, the position, an audit entry and an event", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    const res = await push(shop, [op]).expect(200);
    expect(res.body).toEqual({
      results: [{ opId: op.opId, status: "APPLIED" }],
    });

    const saleId = op.payload.saleId;
    await withTenant(shop.businessId, async (tx) => {
      const sale = await tx.sale.findFirstOrThrow({
        include: { lines: true, tenders: true },
        where: { id: saleId },
      });
      expect(sale).toMatchObject({
        branchId: shop.branchId,
        deviceId: shop.deviceId,
        kind: "BASKET",
        number: op.payload.number,
        status: "COMPLETED",
        total: 9000n,
      });
      expect(sale.completedAt).not.toBeNull();
      expect(sale.lines).toHaveLength(1);
      expect(sale.tenders[0]).toMatchObject({
        amount: 9000n,
        evidenceClass: "MERCHANT_REPORTED",
        method: "CASH",
        status: "CONFIRMED",
      });
      const movements = await tx.stockMovement.findMany({
        where: { sourceId: saleId },
      });
      expect(movements).toHaveLength(1);
      expect(movements[0]).toMatchObject({ quantity: -2000n, type: "SALE" });
      const audit = await tx.auditEvent.findMany({
        where: { resourceId: saleId },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: "sale.recorded",
        deviceId: shop.deviceId,
      });
    });
    expect(await onHand(shop)).toBe(18_000n);
    const events = await opsDb.outboxEvent.findMany({
      where: { aggregateId: saleId },
    });
    expect(events.map((event) => event.type)).toEqual(["sale.completed"]);
  });

  it("answers a retried operation DUPLICATE and deducts stock once", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    await push(shop, [op]).expect(200);
    const again = await push(shop, [op]).expect(200);
    expect(again.body.results).toEqual([
      { opId: op.opId, status: "DUPLICATE" },
    ]);
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("deducts once when the same operation arrives twice at the same moment", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    const answers = await Promise.all([push(shop, [op]), push(shop, [op])]);
    const statuses = answers
      .map((res) => (res.body.results as SyncOpResult[])[0]?.status)
      .sort();
    expect(statuses).toEqual(["APPLIED", "DUPLICATE"]);
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("treats the same sale under a new operation id as the same sale", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    await push(shop, [op]).expect(200);
    const res = await push(shop, [{ ...op, opId: newId() }]).expect(200);
    expect(res.body.results[0].status).toBe("DUPLICATE");
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("rejects a sale whose numbers do not agree, records nothing, and gives the same answer on retry", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop, { total: "8000" });
    for (const _attempt of [1, 2]) {
      const res = await push(shop, [op]).expect(200);
      expect(res.body.results).toEqual([
        { code: "AMOUNT_MISMATCH", opId: op.opId, status: "REJECTED" },
      ]);
    }
    expect(await onHand(shop)).toBe(20_000n);
    await withTenant(shop.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(0);
    });
  });

  it("rejects one malformed operation without losing the others in the batch", async () => {
    const shop = await createDemoShop(opsDb);
    const good = saleOp(shop);
    const bad = { ...saleOp(shop), payload: { nonsense: true } };
    const unknown = { ...saleOp(shop), type: "sale.teleport" };
    const res = await push(shop, [bad, good, unknown]).expect(200);
    const results: SyncOpResult[] = res.body.results;
    const answer = (opId: string) => results.find((r) => r.opId === opId);
    expect(answer(good.opId)).toEqual({ opId: good.opId, status: "APPLIED" });
    expect(answer(bad.opId)).toMatchObject({
      code: "VALIDATION_FAILED",
      status: "REJECTED",
    });
    // A kind of operation the server has never heard of is kept, not refused.
    expect(answer(unknown.opId)).toMatchObject({
      code: "OPERATION_UNKNOWN",
      status: "HELD",
    });
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("applies a batch in the device's order, whatever order it arrives in", async () => {
    const shop = await createDemoShop(opsDb);
    const first = saleOp(shop);
    const second = saleOp(shop);
    const res = await push(shop, [second, first]).expect(200);
    const order = (res.body.results as SyncOpResult[]).map((r) => r.opId);
    expect(order).toEqual([first.opId, second.opId]);
  });

  it("lets a sale go through with too little stock, and flags it", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 1000n });
    const op = saleOp(shop);
    await push(shop, [op]).expect(200);
    expect(await onHand(shop)).toBe(-1000n);
    await withTenant(shop.businessId, async (tx) => {
      const sale = await tx.sale.findFirstOrThrow();
      expect(sale.flags).toContain("NEGATIVE_STOCK");
    });
  });

  it("rejects a sale of another business's product and touches neither shop", async () => {
    const [mine, theirs] = await Promise.all([
      createDemoShop(opsDb),
      createDemoShop(opsDb),
    ]);
    const op = saleOp(theirs);
    const res = await push(mine, [op]).expect(200);
    expect(res.body.results[0]).toMatchObject({
      code: "NOT_FOUND",
      status: "REJECTED",
    });
    expect(await onHand(theirs)).toBe(20_000n);
    await withTenant(theirs.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(0);
    });
  });

  it("rejects a second sale that reuses a sale number", async () => {
    const shop = await createDemoShop(opsDb);
    const first = saleOp(shop);
    const clash = saleOp(shop, { number: first.payload.number });
    const res = await push(shop, [first, clash]).expect(200);
    expect(res.body.results[1]).toMatchObject({
      code: "CONFLICT",
      status: "REJECTED",
    });
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("refuses a request with no token, an unknown token, or a phone not yet approved", async () => {
    const shop = await createDemoShop(opsDb);
    const body = { ops: [saleOp(shop)] };
    const none = await request(app)
      .post("/v1/sync/push")
      .send(body)
      .expect(401);
    expect(none.body.code).toBe("UNAUTHENTICATED");
    await request(app)
      .post("/v1/sync/push")
      .set("Authorization", "Bearer not-a-real-token")
      .send(body)
      .expect(401);
    const pending = await createDemoShop(opsDb, { deviceStatus: "PENDING" });
    await push(pending, [saleOp(pending)]).expect(403);
  });

  it("holds what a revoked phone sends for a manager, and applies none of it", async () => {
    const revoked = await createDemoShop(opsDb, { deviceStatus: "REVOKED" });
    const op = saleOp(revoked);
    const res = await push(revoked, [op]).expect(200);
    expect(res.body.results).toEqual([
      { code: "DEVICE_REVOKED", opId: op.opId, status: "HELD" },
    ]);
    expect(await onHand(revoked)).toBe(20_000n);
    // Sent again, it hears the same answer and is kept once.
    expect((await push(revoked, [op]).expect(200)).body.results).toEqual([
      { code: "DEVICE_REVOKED", opId: op.opId, status: "HELD" },
    ]);
    const kept = await withTenant(revoked.businessId, (tx) =>
      tx.syncOp.findMany({ where: { opId: op.opId } }),
    );
    expect(kept).toMatchObject([
      {
        membershipId: revoked.membershipId,
        payload: { number: op.payload.number, total: "9000" },
        schemaVersion: 1,
        status: "HELD",
      },
    ]);
    // Everything else stays shut to it.
    const pull = await request(app)
      .get("/v1/sync/pull")
      .set("Authorization", `Bearer ${revoked.deviceToken}`)
      .expect(403);
    expect(pull.body.code).toBe("DEVICE_REVOKED");
  });

  it("accepts a sale as the first release of the app sent it, to the letter", async () => {
    const shop = await createDemoShop(opsDb);
    // Frozen: this is the version 1 payload, byte for byte but for its ids.
    const frozen = JSON.parse(
      `{"opId":"${newId()}","seq":1,"type":"sale.record","schemaVersion":1,` +
        `"occurredAt":"${new Date().toISOString()}","payload":{"saleId":"${newId()}",` +
        `"number":"K7-900001","lines":[{"id":"${newId()}","variantId":"${shop.variantId}",` +
        `"name":"Milo 400g","quantity":"3000","unitPrice":"4500","lineTotal":"13500"}],` +
        `"tenders":[{"id":"${newId()}","method":"CASH","amount":"13500"}],"total":"13500"}}`,
    ) as unknown;
    const res = await push(shop, [frozen]).expect(200);
    expect(res.body.results).toMatchObject([{ status: "APPLIED" }]);
    expect(await onHand(shop)).toBe(17_000n);
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ include: { lines: true, tenders: true } }),
    );
    expect(sale).toMatchObject({
      kind: "BASKET",
      lines: [{ count: 3000n, discount: 0n, factor: 1000n, lineTotal: 13500n }],
      number: "K7-900001",
      tenders: [{ amount: 13500n, method: "CASH" }],
      total: 13500n,
    });
  });

  it("holds an operation of a version it does not know, and never drops it", async () => {
    const shop = await createDemoShop(opsDb);
    const future = { ...saleOp(shop), schemaVersion: 99 };
    const unheard = { ...saleOp(shop), type: "stocktake.count" };
    const res = await push(shop, [future, unheard]).expect(200);
    expect(res.body.results).toMatchObject([
      { code: "OPERATION_UNKNOWN", status: "HELD" },
      { code: "OPERATION_UNKNOWN", status: "HELD" },
    ]);
    expect(await onHand(shop)).toBe(20_000n);
  });

  it("flags a sale dated ahead of now or long before, and counts it on the day it arrived", async () => {
    const shop = await createDemoShop(opsDb);
    const MINUTE = 60_000;
    const DAY = 24 * 60 * MINUTE;
    const at = (ms: number) => ({
      ...saleOp(shop),
      occurredAt: new Date(Date.now() + ms).toISOString(),
    });
    const ops = [at(11 * MINUTE), at(9 * MINUTE), at(-8 * DAY), at(-6 * DAY)];
    await push(shop, ops).expect(200);
    const sales = await withTenant(shop.businessId, (tx) =>
      tx.sale.findMany({
        orderBy: { number: "asc" },
        select: { businessDate: true, flags: true, occurredAt: true },
      }),
    );
    const day = (date: Date) => date.toISOString().slice(0, 10);
    const today = day(new Date());
    expect(sales.map((sale) => sale.flags)).toEqual([
      ["CLOCK_AHEAD"],
      [],
      ["CLOCK_BEHIND"],
      [],
    ]);
    // A wrong clock does not choose the day a sale is reported on.
    expect(day(sales[0]?.businessDate ?? new Date(0))).toBe(today);
    expect(day(sales[2]?.businessDate ?? new Date(0))).toBe(today);
    // A phone a few days offline is believed.
    expect(day(sales[3]?.businessDate ?? new Date(0))).toBe(
      day(new Date(Date.now() - 6 * DAY)),
    );
    // What the phone said is kept either way.
    expect(sales[2]?.occurredAt.toISOString()).toBe(ops[2]?.occurredAt);
  });

  it("records the sale against whoever was active on the phone", async () => {
    const shop = await createDemoShop(opsDb);
    const cashier = await addMember(shop, "CASHIER");
    const theirs = saleOp(shop, { staffId: cashier });
    const unnamed = saleOp(shop);

    const res = await push(shop, [theirs, unnamed]).expect(200);

    const { results } = res.body as { results: { status: string }[] };
    expect(results.map((result) => result.status)).toEqual([
      "APPLIED",
      "APPLIED",
    ]);
    const sellers = await withTenant(shop.businessId, (tx) =>
      tx.sale.findMany({
        orderBy: { number: "asc" },
        select: { createdBy: true },
      }),
    );
    // A sale that names nobody belongs to the person signed in on the phone.
    expect(sellers).toEqual([
      { createdBy: cashier },
      { createdBy: shop.membershipId },
    ]);
  });

  it("refuses a sale by someone who is not of this branch, holds one by someone suspended or no longer allowed to sell, and moves no stock", async () => {
    const shop = await createDemoShop(opsDb);
    const other = await createDemoShop(opsDb);
    const keeper = await addMember(shop, "STOCK_KEEPER");
    const suspended = await addMember(shop, "CASHIER", { status: "SUSPENDED" });
    const elsewhere = await addMember(shop, "CASHIER", { allBranches: false });

    const res = await push(
      shop,
      [keeper, suspended, elsewhere, other.membershipId, newId()].map(
        (staffId) => saleOp(shop, { staffId }),
      ),
    ).expect(200);

    // Someone suspended, or whose access was taken since, did sell: a
    // manager decides what to make of it.
    expect(
      (res.body.results as SyncOpResult[]).map((result) => [
        result.status,
        result.code,
      ]),
    ).toEqual([
      ["HELD", "FORBIDDEN"],
      ["HELD", "FORBIDDEN"],
      ["REJECTED", "FORBIDDEN"],
      ["REJECTED", "FORBIDDEN"],
      ["REJECTED", "FORBIDDEN"],
    ]);
    expect(await onHand(shop)).toBe(20_000n);
  });

  it("refuses a business whose verification is overdue (INV-15), and holds a suspended one's sales", async () => {
    const draft = await createDemoShop(opsDb, {
      businessStatus: "DRAFT",
      verificationDueAt: new Date(Date.now() - 1000),
    });
    const res = await push(draft, [saleOp(draft)]).expect(403);
    expect(res.body.code).toBe("VERIFICATION_DUE");
    const suspended = await createDemoShop(opsDb, {
      businessStatus: "SUSPENDED",
    });
    const held = await push(suspended, [saleOp(suspended)]).expect(200);
    expect(held.body.results).toMatchObject([
      { code: "BUSINESS_SUSPENDED", status: "HELD" },
    ]);
    expect(await onHand(draft)).toBe(20_000n);
    expect(await onHand(suspended)).toBe(20_000n);
  });

  it("refuses a body that is not a batch", async () => {
    const shop = await createDemoShop(opsDb);
    const res = await push(shop, []).expect(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
  });
});

describe("GET /v1/sync/pull", () => {
  const pull = (shop: DemoShop, query = "") =>
    request(app)
      .get(`/v1/sync/pull${query}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`);
  const page = async (shop: DemoShop, query = "") =>
    (await pull(shop, query).expect(200)).body as PullPage;
  /** Every page of a pass, from a cursor or from nothing. */
  const pass = async (shop: DemoShop, cursor?: string) => {
    const pages: PullPage[] = [];
    let next = cursor;
    do {
      const got = await page(shop, next ? `?cursor=${next}` : "");
      pages.push(got);
      next = got.cursor;
    } while (pages.at(-1)?.more);
    return pages;
  };
  /** Makes everything the business holds look ten minutes old: past the overlap. */
  const age = (shop: DemoShop) =>
    ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      for (const table of [
        "category",
        "product",
        "variant",
        "selling_unit",
        "stock_position",
      ])
        await tx.$executeRawUnsafe(
          `UPDATE ${table} SET updated_at = updated_at - interval '10 minutes'`,
        );
    });
  const none = {
    categories: [],
    customers: [],
    products: [],
    stock: [],
    units: [],
    variants: [],
  };

  it("gives a phone with no cursor its shop and everything it sells, with money as strings", async () => {
    const shop = await createDemoShop(opsDb, { name: "Kofi's Cold Store" });
    const got = await page(shop);
    expect(got).toEqual({
      // The demo shop's phone is its owner's.
      access: { costs: true, customers: true },
      branch: { name: "Main shop" },
      business: { name: "Kofi's Cold Store" },
      changes: {
        categories: [],
        customers: [],
        products: [
          {
            categoryId: null,
            id: expect.any(String) as string,
            imageUrl: null,
            kind: "STOCKED",
            name: "Milo 400g",
            status: "ACTIVE",
            taxCategoryId: null,
          },
        ],
        stock: [
          {
            averageCost: null,
            onHand: "20000",
            reorderAt: null,
            variantId: shop.variantId,
          },
        ],
        units: [
          {
            barcode: null,
            factor: "1000",
            id: shop.variantId,
            name: "piece",
            price: "4500",
            status: "ACTIVE",
            variantId: shop.variantId,
          },
        ],
        variants: [
          {
            baseUnit: "piece",
            id: shop.variantId,
            name: null,
            productId: got.changes.products[0]?.id,
            status: "ACTIVE",
          },
        ],
      },
      cursor: expect.any(String) as string,
      device: { code: "K7" },
      me: shop.membershipId,
      more: false,
      reset: true,
      settings: {
        discountLimitBp: 500,
        offlineWindowDays: 7,
        providerPaused: false,
        stockTools: false,
        subscriptionSuspended: false,
        tax: { categories: [], enabled: false, inclusive: true },
      },
      // Nobody has a PIN: only whoever is signed in, who sells on it.
      staff: [
        {
          id: got.me,
          name: expect.any(String) as string,
          permissions: usualAccess("OWNER"),
          pinSalt: "",
          pinVerifier: "",
          role: "OWNER",
        },
      ],
    });
  });

  it("sends whoever is signed in, and for older apps the staff who have a PIN, and nobody else", async () => {
    const shop = await createDemoShop(opsDb);
    const member = (
      role: "CASHIER" | "MANAGER" | "STOCK_KEEPER",
      change: {
        allBranches?: boolean;
        pin?: boolean;
        status?: "SUSPENDED";
      } = {},
    ) =>
      addMember(shop, role, {
        allBranches: change.allBranches ?? true,
        ...(change.pin === false
          ? {}
          : { pinSalt: "a".repeat(32), pinVerifier: "b".repeat(64) }),
        ...(change.status ? { status: change.status } : {}),
      });
    const cashier = await member("CASHIER");
    const keeper = await member("STOCK_KEEPER");
    await member("CASHIER", { pin: false });
    await member("CASHIER", { status: "SUSPENDED" });
    // Limited to branches, and this is not one of them.
    await member("MANAGER", { allBranches: false });

    const { me, staff } = await page(shop);
    expect(staff.filter((one) => one.id !== me)).toEqual([
      {
        id: cashier,
        name: "cashier",
        permissions: usualAccess("CASHIER"),
        pinSalt: "a".repeat(32),
        pinVerifier: "b".repeat(64),
        role: "CASHIER",
      },
      {
        id: keeper,
        name: "stock_keeper",
        permissions: usualAccess("STOCK_KEEPER"),
        pinSalt: "a".repeat(32),
        pinVerifier: "b".repeat(64),
        role: "STOCK_KEEPER",
      },
    ]);
  });

  it("then sends only what changed, reading again whatever changed in the five minutes before", async () => {
    const shop = await createDemoShop(opsDb);
    const [first] = await pass(shop);
    await age(shop);

    // Nothing changed since: nothing is sent, and the phone is not started over.
    const quiet = await page(shop, `?cursor=${first?.cursor ?? ""}`);
    expect(quiet).toMatchObject({ changes: none, more: false, reset: false });

    // A price changes: that unit comes, alone.
    await opsDb.sellingUnit.update({
      data: { price: 4700n, updatedAt: new Date() },
      where: {
        businessId_id: { businessId: shop.businessId, id: shop.variantId },
      },
    });
    const changed = await page(shop, `?cursor=${quiet.cursor}`);
    expect(changed.changes).toMatchObject({
      ...none,
      units: [{ id: shop.variantId, price: "4700" }],
    });

    // Asked again at once, it is sent again: it changed inside the overlap,
    // and the phone keeps a row it already has without harm.
    const again = await page(shop, `?cursor=${changed.cursor}`);
    expect(again.changes.units).toHaveLength(1);

    // A change stamped three minutes before the last pass began, as one
    // committed late would be, is still caught. One ten minutes old is not.
    const stampUnit = (minutes: number) =>
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
        await tx.$executeRawUnsafe(
          `UPDATE selling_unit SET updated_at = now() - interval '${String(minutes)} minutes'`,
        );
      });
    await stampUnit(3);
    expect(
      (await page(shop, `?cursor=${again.cursor}`)).changes.units,
    ).toHaveLength(1);
    await stampUnit(10);
    expect((await page(shop, `?cursor=${again.cursor}`)).changes.units).toEqual(
      [],
    );
  });

  it("sends a whole catalogue of two thousand products in pages, each once, in under five megabytes", async () => {
    const shop = await createDemoShop(opsDb);
    const { businessId } = shop;
    const ids = Array.from({ length: 2000 }, () => newId());
    await opsDb.product.createMany({
      data: ids.map((id, n) => ({
        businessId,
        id,
        name: `Product ${String(n).padStart(4, "0")} with a name of ordinary length`,
      })),
    });
    await opsDb.variant.createMany({
      data: ids.map((id) => ({ businessId, id, productId: id })),
    });
    await opsDb.sellingUnit.createMany({
      data: ids.flatMap((id, n) => [
        {
          businessId,
          factor: 1000n,
          id,
          name: "piece",
          price: 450n,
          variantId: id,
        },
        {
          barcode: `P${String(n).padStart(12, "0")}${businessId.slice(-6)}`,
          businessId,
          factor: 24_000n,
          id: newId(),
          name: "carton",
          price: 10_000n,
          variantId: id,
        },
      ]),
    });

    const first = await page(shop);
    // Asking again with nothing kept gives the same page: a pull cut short
    // carries on from the last page the phone kept.
    expect((await page(shop)).changes).toEqual(first.changes);

    const pages = await pass(shop);
    const count = (key: keyof PullPage["changes"]) =>
      pages.flatMap((got) => got.changes[key] as { id?: string }[]);
    expect(pages.length).toBeGreaterThan(10);
    for (const got of pages)
      expect(
        Object.values(got.changes).reduce((sum, rows) => sum + rows.length, 0),
      ).toBeLessThanOrEqual(500);
    // Two thousand and the demo shop's own one.
    expect(count("products")).toHaveLength(2001);
    expect(count("variants")).toHaveLength(2001);
    expect(count("units")).toHaveLength(4001);
    expect(new Set(count("units").map((row) => row.id)).size).toBe(4001);
    // A variant is never sent before its product, nor a unit before its variant.
    const order = pages.flatMap((got) =>
      (["products", "variants", "units", "stock"] as const).filter(
        (key) => got.changes[key].length > 0,
      ),
    );
    expect(order.join(" ")).toMatch(
      /^(products ?)+(variants ?)+(units ?)+stock$/,
    );
    const bytes = pages.reduce(
      (sum, got) => sum + Buffer.byteLength(JSON.stringify(got)),
      0,
    );
    expect(bytes).toBeLessThan(5 * 1024 * 1024);
  }, 60_000);

  it("sends a removed category as a tombstone, and an archived product as archived", async () => {
    const shop = await createDemoShop(opsDb);
    const { businessId } = shop;
    const categoryId = newId();
    await opsDb.category.create({
      data: { businessId, id: categoryId, name: "Drinks", position: 1 },
    });
    const [first] = await pass(shop);
    expect(first?.changes.categories).toEqual([
      { deleted: false, id: categoryId, name: "Drinks", position: 1 },
    ]);
    await age(shop);

    const now = new Date();
    await opsDb.category.update({
      data: { deletedAt: now, updatedAt: now },
      where: { businessId_id: { businessId, id: categoryId } },
    });
    await opsDb.product.updateMany({
      data: { status: "ARCHIVED", updatedAt: now },
      where: { businessId },
    });
    const next = await page(shop, `?cursor=${first?.cursor ?? ""}`);
    expect(next.changes).toMatchObject({
      ...none,
      categories: [{ deleted: true, id: categoryId }],
      products: [{ name: "Milo 400g", status: "ARCHIVED" }],
    });
  });

  it("prices a unit as the phone's own branch sells it", async () => {
    const shop = await createDemoShop(opsDb);
    const { branchId, businessId } = shop;
    await opsDb.branchPriceOverride.create({
      data: {
        branchId,
        businessId,
        price: 4900n,
        sellingUnitId: shop.variantId,
      },
    });
    expect((await page(shop)).changes.units[0]?.price).toBe("4900");
  });

  it("keeps cost from a phone whose member may not see it, and starts a phone over when that changes", async () => {
    const shop = await createDemoShop(opsDb);
    await opsDb.stockPosition.updateMany({
      data: { averageCost: 3_800_000n },
      where: { businessId: shop.businessId },
    });
    const asOwner = await page(shop);
    expect(asOwner.changes.stock[0]?.averageCost).toBe("3800000");

    // The member signed in on the phone becomes a Manager, who still sees
    // cost, and then a Cashier, who does not.
    const become = (role: "CASHIER" | "MANAGER") =>
      opsDb.membership.update({
        data: { role },
        where: {
          businessId_id: { businessId: shop.businessId, id: shop.membershipId },
        },
      });
    await become("MANAGER");
    expect((await page(shop, `?cursor=${asOwner.cursor}`)).reset).toBe(false);
    await become("CASHIER");

    const asCashier = await pull(shop, `?cursor=${asOwner.cursor}`).expect(200);
    const body = asCashier.body as PullPage;
    // Its old cursor was made for a role that saw cost: it starts over.
    expect(body).toMatchObject({
      access: { costs: false, customers: true },
      reset: true,
    });
    expect(body.changes.stock).toEqual([
      { onHand: "20000", reorderAt: null, variantId: shop.variantId },
    ]);
    // Nothing in what it is sent to keep speaks of cost.
    expect(JSON.stringify(body.changes)).not.toMatch(/cost/i);
    expect(asCashier.text).not.toContain("3800000");
  });

  it("keeps what the phone says of itself: when it was seen, what it holds, the app it runs", async () => {
    const shop = await createDemoShop(opsDb);
    const oldest = "2026-11-10T09:30:00.000Z";

    await pull(shop, `?queued=3&oldest=${encodeURIComponent(oldest)}`)
      .set("X-App-Version", "0.4.2")
      .expect(200);

    const device = await opsDb.device.findFirstOrThrow({
      where: { id: shop.deviceId },
    });
    expect(Date.now() - (device.lastSeenAt?.getTime() ?? 0)).toBeLessThan(
      60_000,
    );
    expect(device).toMatchObject({ appVersion: "0.4.2", queueLength: 3 });
    expect(device.oldestQueuedAt?.toISOString()).toBe(oldest);

    // Its queue empties: the next contact says so at once.
    await pull(shop, "?queued=0").expect(200);
    const after = await opsDb.device.findFirstOrThrow({
      where: { id: shop.deviceId },
    });
    expect(after).toMatchObject({ oldestQueuedAt: null, queueLength: 0 });
  });

  it("sends the business's customers to a member who may see them, and to nobody else", async () => {
    const shop = await createDemoShop(opsDb);
    const { businessId } = shop;
    const id = newId();
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
      await tx.customer.create({
        data: { businessId, id, name: "Ama Mensah", phone: "+233241234567" },
      });
    });
    const asOwner = await page(shop);
    expect(asOwner.changes.customers).toEqual([
      { deleted: false, id, name: "Ama Mensah", phone: "+233241234567" },
    ]);

    // A Stock keeper signs in on the phone: no customers, and a fresh start.
    await opsDb.membership.update({
      data: { role: "STOCK_KEEPER" },
      where: { businessId_id: { businessId, id: shop.membershipId } },
    });
    const asKeeper = await pull(shop, `?cursor=${asOwner.cursor}`).expect(200);
    expect(asKeeper.body).toMatchObject({
      access: { costs: false, customers: false },
      changes: { customers: [] },
      reset: true,
    });
    expect(asKeeper.text).not.toContain("Ama Mensah");
    expect(asKeeper.text).not.toContain("241234567");
  });

  it("never shows another business's products", async () => {
    const [mine] = await Promise.all([
      createDemoShop(opsDb),
      createDemoShop(opsDb, { product: "Someone else's rice" }),
    ]);
    const got = await page(mine);
    expect(got.changes.products.map((row) => row.name)).toEqual(["Milo 400g"]);
    expect(got.changes.units).toHaveLength(1);
  });

  it("needs a device", async () => {
    await request(app).get("/v1/sync/pull").expect(401);
  });

  it("refuses unknown query keys and a cursor it did not make", async () => {
    const shop = await createDemoShop(opsDb);
    await pull(shop, "?limit=1000000").expect(400);
    await pull(shop, "?after=01900000-0000-7000-8000-000000000001").expect(400);
    await pull(shop, "?cursor=not-a-cursor").expect(400);
    const forged = Buffer.from(
      JSON.stringify({
        access: "ck",
        after: null,
        at: 99,
        from: null,
        started: "x",
      }),
    ).toString("base64url");
    await pull(shop, `?cursor=${forged}`).expect(400);
    await pull(shop, "?queued=-1").expect(400);
  });
});
