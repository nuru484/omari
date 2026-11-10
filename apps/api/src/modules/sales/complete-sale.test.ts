import {
  type MemberRole,
  newId,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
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

let counter = 0;
/** A sale of the demo shop's Milo, sold by the piece at GHS 45.00, as the phone sends it. */
function sale(shop: DemoShop, change: object = {}): SaleRecord2Wire {
  counter++;
  return {
    customerId: null,
    kind: "BASKET",
    lines: [line(shop)],
    note: null,
    number: `K7-${String(counter).padStart(6, "0")}`,
    overrideId: null,
    saleId: newId(),
    tenders: [tender("9000")],
    total: "9000",
    ...change,
  } as SaleRecord2Wire;
}
const line = (shop: DemoShop, change: object = {}) => ({
  count: "2000",
  discount: "0",
  factor: "1000",
  id: newId(),
  lineTotal: "9000",
  name: "Milo 400g, piece",
  unitId: shop.variantId,
  unitPrice: "4500",
  variantId: shop.variantId,
  ...change,
});
const tender = (amount: string, change: object = {}) => ({
  amount,
  id: newId(),
  method: "CASH",
  reference: null,
  ...change,
});

let seq = 0;
const push = (shop: DemoShop, record: SaleRecord2Wire, opId = newId()) =>
  request(app)
    .post("/v1/sync/push")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .send({
      ops: [
        {
          occurredAt: new Date().toISOString(),
          opId,
          payload: record,
          schemaVersion: 2,
          seq: ++seq,
          type: "sale.record",
        },
      ],
    });
const result = async (sent: ReturnType<typeof push>) =>
  ((await sent.expect(200)).body as { results: SyncOpResult[] }).results[0];
const applied = async (shop: DemoShop, record: SaleRecord2Wire) => {
  expect(await result(push(shop, record))).toMatchObject({ status: "APPLIED" });
  return record;
};

/** Everything the server kept of a sale. */
const kept = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, async (tx) => ({
    credit: await tx.creditEntry.findMany({ where: { saleId } }),
    lines: await tx.saleLine.findMany({
      orderBy: { lineTotal: "asc" },
      where: { saleId },
    }),
    movements: await tx.stockMovement.findMany({ where: { sourceId: saleId } }),
    position: await tx.stockPosition.findFirst({
      where: { variantId: shop.variantId },
    }),
    receipt: await tx.receipt.findFirst({ where: { saleId } }),
    sale: await tx.sale.findFirstOrThrow({ where: { id: saleId } }),
    tenders: await tx.saleTender.findMany({
      orderBy: { amount: "asc" },
      where: { saleId },
    }),
  }));

/** Runs SQL inside the shop as the schema owner, which row-level security binds too. */
const inShop = <T>(shop: DemoShop, work: (tx: typeof ownerDb) => Promise<T>) =>
  ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
    return work(tx as typeof ownerDb);
  });

async function member(shop: DemoShop, role: Exclude<MemberRole, "OWNER">) {
  const person = await appDb.person.create({
    data: { id: newId(), phone: newPhone() },
  });
  const id = newId();
  await opsDb.membership.create({
    data: {
      businessId: shop.businessId,
      id,
      name: role.toLowerCase(),
      personId: person.id,
      role,
    },
  });
  return id;
}

async function customer(shop: DemoShop, name = "Ama Mensah") {
  const id = newId();
  await inShop(shop, (tx) =>
    tx.customer.create({
      data: { businessId: shop.businessId, id, name, phone: newPhone() },
    }),
  );
  return id;
}

describe("completing a sale", () => {
  it("S1: a cash sale takes stock, keeps what it cost, and is merchant-reported", async () => {
    // Milo: 10 pieces at an average cost of GHS 35.00. Two sell at GHS 45.00.
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    await opsDb.stockPosition.updateMany({
      data: { averageCost: 3_500_000n },
      where: { businessId: shop.businessId },
    });
    const record = await applied(shop, sale(shop));

    const got = await kept(shop, record.saleId);
    expect(got.sale).toMatchObject({
      flags: [],
      kind: "BASKET",
      status: "COMPLETED",
      total: 9000n,
    });
    expect(got.tenders).toMatchObject([
      {
        amount: 9000n,
        evidenceClass: "MERCHANT_REPORTED",
        method: "CASH",
        status: "CONFIRMED",
      },
    ]);
    expect(got.lines).toMatchObject([
      {
        costSnapshot: 3_500_000n,
        count: 2000n,
        discount: 0n,
        factor: 1000n,
        lineTotal: 9000n,
        quantity: 2000n,
        sellingUnitId: shop.variantId,
      },
    ]);
    expect(got.movements).toMatchObject([{ quantity: -2000n, type: "SALE" }]);
    expect(got.position?.onHand).toBe(8000n);
    expect(got.receipt?.token).toMatch(/^[0-9A-Za-z]{22}$/);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "sale.recorded", resourceId: record.saleId },
    });
    expect(audit.after).toMatchObject({ kind: "BASKET", total: "9000" });
  });

  it("takes base units out of stock for a selling unit that holds many", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    const carton = newId();
    await opsDb.sellingUnit.create({
      data: {
        businessId: shop.businessId,
        factor: 24_000n,
        id: carton,
        name: "carton",
        price: 105_000n,
        variantId: shop.variantId,
      },
    });
    // Three cartons at GHS 1,050.00 with GHS 50.00 off.
    const record = await applied(
      shop,
      sale(shop, {
        lines: [
          line(shop, {
            count: "3000",
            discount: "5000",
            factor: "24000",
            lineTotal: "310000",
            name: "Milo 400g, carton",
            unitId: carton,
            unitPrice: "105000",
          }),
        ],
        tenders: [tender("310000")],
        total: "310000",
      }),
    );
    const got = await kept(shop, record.saleId);
    expect(got.lines[0]).toMatchObject({
      count: 3000n,
      discount: 5000n,
      quantity: 72_000n,
      sellingUnitId: carton,
    });
    expect(got.movements[0]?.quantity).toBe(-72_000n);
    expect(got.position?.onHand).toBe(28_000n);
  });

  it("charges a credit tender to the customer's book, under the customer the business really has", async () => {
    const shop = await createDemoShop(opsDb);
    const ama = await customer(shop);
    // Another phone knew Ama under an id of its own.
    const alias = newId();
    await inShop(shop, (tx) =>
      tx.customerAlias.create({
        data: { aliasId: alias, businessId: shop.businessId, customerId: ama },
      }),
    );
    const record = await applied(
      shop,
      sale(shop, {
        customerId: alias,
        tenders: [
          tender("5000"),
          tender("3000", { method: "CREDIT" }),
          tender("1000", {
            method: "EXTERNAL",
            reference: "MoMo 024 123 4567",
          }),
        ],
      }),
    );

    const got = await kept(shop, record.saleId);
    expect(got.sale.customerId).toBe(ama);
    expect(
      got.tenders.map((row) => [
        row.method,
        row.amount,
        row.evidenceClass,
        row.reference,
      ]),
    ).toEqual([
      ["EXTERNAL", 1000n, "MERCHANT_REPORTED", "MoMo 024 123 4567"],
      ["CREDIT", 3000n, "MERCHANT_REPORTED", null],
      ["CASH", 5000n, "MERCHANT_REPORTED", null],
    ]);
    expect(got.credit).toMatchObject([
      { amount: 3000n, customerId: ama, type: "CHARGE" },
    ]);
    const owed = await inShop(shop, (tx) =>
      tx.customer.findFirstOrThrow({ where: { id: ama } }),
    );
    expect(owed.balance).toBe(3000n);
  });

  it("records an amount with no lines, and a line of something not counted, without touching stock", async () => {
    const shop = await createDemoShop(opsDb);
    const amountOnly = await applied(
      shop,
      sale(shop, {
        kind: "AMOUNT_ONLY",
        lines: [],
        note: "Hair braiding",
        tenders: [tender("5000")],
        total: "5000",
      }),
    );
    const got = await kept(shop, amountOnly.saleId);
    expect(got.sale).toMatchObject({
      kind: "AMOUNT_ONLY",
      note: "Hair braiding",
      total: 5000n,
    });
    expect([got.lines, got.movements]).toEqual([[], []]);

    await opsDb.product.updateMany({
      data: { kind: "UNTRACKED" },
      where: { businessId: shop.businessId },
    });
    const service = await applied(shop, sale(shop));
    const untouched = await kept(shop, service.saleId);
    expect(untouched.lines[0]?.costSnapshot).toBeNull();
    expect(untouched.movements).toEqual([]);
    expect(untouched.position?.onHand).toBe(20_000n);
  });

  it("flags a discount over the seller's limit, unless a manager gave it or approved it", async () => {
    const shop = await createDemoShop(opsDb);
    const cashier = await member(shop, "CASHIER");
    // GHS 10.00 off GHS 90.00: over the 5% a seller may give alone.
    const discounted = (change: object = {}) =>
      sale(shop, {
        lines: [line(shop, { discount: "1000", lineTotal: "8000" })],
        staffId: cashier,
        tenders: [tender("8000")],
        total: "8000",
        ...change,
      });
    const flags = async (record: SaleRecord2Wire) =>
      (await kept(shop, (await applied(shop, record)).saleId)).sale.flags;

    expect(await flags(discounted())).toEqual(["DISCOUNT_UNAPPROVED"]);
    // Within the limit, or given by the owner: nothing to look at.
    expect(
      await flags(
        discounted({
          lines: [line(shop, { discount: "450", lineTotal: "8550" })],
          tenders: [tender("8550")],
          total: "8550",
        }),
      ),
    ).toEqual([]);
    expect(await flags(discounted({ staffId: shop.membershipId }))).toEqual([]);

    // A manager approved it by PIN a moment ago: it serves this one sale.
    const overrideId = newId();
    await inShop(shop, (tx) =>
      tx.saleOverride.create({
        data: {
          approvedBy: shop.membershipId,
          branchId: shop.branchId,
          businessId: shop.businessId,
          expiresAt: new Date(Date.now() + 600_000),
          givenTo: cashier,
          id: overrideId,
        },
      }),
    );
    const approved = discounted({ overrideId });
    expect(await flags(approved)).toEqual([]);
    const used = await inShop(shop, (tx) =>
      tx.saleOverride.findFirstOrThrow({ where: { id: overrideId } }),
    );
    expect(used.usedBy).toBe(approved.saleId);
    expect(await flags(discounted({ overrideId }))).toEqual([
      "DISCOUNT_UNAPPROVED",
    ]);
    // An approval that was never given changes nothing either.
    expect(await flags(discounted({ overrideId: newId() }))).toEqual([
      "DISCOUNT_UNAPPROVED",
    ]);
  });

  it("refuses a sale that does not add up, whole, and keeps one sent twice once", async () => {
    const shop = await createDemoShop(opsDb);
    for (const bad of [
      sale(shop, { total: "9100", tenders: [tender("9100")] }),
      sale(shop, { tenders: [tender("8000")] }),
      sale(shop, { lines: [line(shop, { lineTotal: "8999" })] }),
    ])
      expect(await result(push(shop, bad))).toMatchObject({
        code: "AMOUNT_MISMATCH",
        status: "REJECTED",
      });
    expect(
      await result(
        push(
          shop,
          sale(shop, { tenders: [tender("9000", { method: "CREDIT" })] }),
        ),
      ),
    ).toMatchObject({ code: "CUSTOMER_REQUIRED", status: "REJECTED" });
    expect(
      await result(push(shop, sale(shop, { customerId: newId() }))),
    ).toMatchObject({ code: "NOT_FOUND", status: "REJECTED" });
    expect(
      await result(
        push(shop, sale(shop, { lines: [line(shop, { unitId: newId() })] })),
      ),
    ).toMatchObject({ code: "NOT_FOUND", status: "REJECTED" });
    await withTenant(shop.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(0);
      expect(await tx.stockMovement.count({ where: { type: "SALE" } })).toBe(0);
    });

    const record = sale(shop);
    const opId = newId();
    expect(await result(push(shop, record, opId))).toMatchObject({
      status: "APPLIED",
    });
    expect(await result(push(shop, record, opId))).toMatchObject({
      status: "DUPLICATE",
    });
    // The same sale under another operation is the same sale.
    expect(await result(push(shop, record))).toMatchObject({
      status: "DUPLICATE",
    });
    expect((await kept(shop, record.saleId)).position?.onHand).toBe(18_000n);
  });
});

describe("INVARIANT (INV-3): a completed sale's money cannot change", () => {
  it("is refused to the API's own database role, statement by statement", async () => {
    const shop = await createDemoShop(opsDb);
    const record = await applied(shop, sale(shop));
    const refused = (sql: string) =>
      expect(
        withTenant(shop.businessId, (tx) => tx.$executeRawUnsafe(sql)),
      ).rejects.toThrow(/permission denied|cannot change/);

    for (const sql of [
      `UPDATE sale SET total = 1 WHERE id = '${record.saleId}'`,
      `UPDATE sale SET customer_id = NULL WHERE id = '${record.saleId}'`,
      `UPDATE sale_line SET line_total = 1 WHERE sale_id = '${record.saleId}'`,
      `UPDATE sale_line SET discount = 1 WHERE sale_id = '${record.saleId}'`,
      `UPDATE sale_tender SET amount = 1 WHERE sale_id = '${record.saleId}'`,
      `UPDATE sale_tender SET method = 'CREDIT' WHERE sale_id = '${record.saleId}'`,
      `DELETE FROM sale_line WHERE sale_id = '${record.saleId}'`,
      `DELETE FROM sale_tender WHERE sale_id = '${record.saleId}'`,
      `DELETE FROM sale WHERE id = '${record.saleId}'`,
      `DELETE FROM credit_entry`,
      `UPDATE credit_entry SET amount = 1`,
      // The one column it may write is refused by the sale's own state.
      `UPDATE sale SET status = 'CANCELLED' WHERE id = '${record.saleId}'`,
    ])
      await refused(sql);
    expect((await kept(shop, record.saleId)).sale.total).toBe(9000n);
  });
});

describe("INVARIANT (INV-9): cash, credit and an outside transfer are never provider-verified", () => {
  it("is refused by the database whoever asks", async () => {
    const shop = await createDemoShop(opsDb);
    const record = await applied(shop, sale(shop));
    for (const method of ["CASH", "CREDIT", "EXTERNAL"] as const)
      await expect(
        inShop(shop, (tx) =>
          tx.saleTender.create({
            data: {
              amount: 100n,
              businessId: shop.businessId,
              evidenceClass: "PROVIDER_VERIFIED",
              id: newId(),
              method,
              saleId: record.saleId,
              status: "CONFIRMED",
            },
          }),
        ),
      ).rejects.toThrow();
  });

  it("and the database holds a line to its own sum, and credit to a customer", async () => {
    const shop = await createDemoShop(opsDb);
    const record = await applied(shop, sale(shop));
    await expect(
      inShop(shop, (tx) =>
        tx.saleLine.create({
          data: {
            businessId: shop.businessId,
            count: 2000n,
            id: newId(),
            lineTotal: 8999n,
            nameSnapshot: "Milo",
            quantity: 2000n,
            saleId: record.saleId,
            unitPrice: 4500n,
            variantId: shop.variantId,
          },
        }),
      ),
    ).rejects.toThrow();
    // This sale names no customer: nobody can owe for it.
    await expect(
      inShop(shop, (tx) =>
        tx.saleTender.create({
          data: {
            amount: 100n,
            businessId: shop.businessId,
            evidenceClass: "MERCHANT_REPORTED",
            id: newId(),
            method: "CREDIT",
            saleId: record.saleId,
            status: "CONFIRMED",
          },
        }),
      ),
    ).rejects.toThrow(/needs a customer/);
  });
});
