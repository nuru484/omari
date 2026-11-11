import {
  type CreditAccount,
  type CreditBook,
  type CustomerImportPlan,
  newId,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it, vi } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, newPhone } from "../../../test/person";
import { shopWithOwner, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import * as logging from "../../platform/logging";
import { mountRoutes } from "../../routes";
import { checkCredit } from "./credit.usecase";

/*
 * The credit book (design 7.17, build plan 6.2): entries are only added,
 * the balance is their sum (INV-11), cash is taken online and offline,
 * debt has an age, a limit and a due date, and some of it is forgiven.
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

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;
type Api = ReturnType<typeof caller>;
const phoneOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const at = (shop: { businessId: string }, rest = "") =>
  `/businesses/${shop.businessId}/customers${rest}`;

async function customerOf(shop: { businessId: string }, as: Api, name = "Ama") {
  const body = { id: newId(), name, phone: newPhone() };
  await as.post(at(shop), body).expect(201);
  return body;
}
const account = async (shop: { businessId: string }, as: Api, id: string) =>
  (await as.get(at(shop, `/${id}/credit`)).expect(200)).body as CreditAccount;

let seq = 0;
/** A sale of Milo on credit, as the phone records it, made `daysAgo` days back. */
async function onCredit(
  shop: DemoShop,
  customerId: string,
  pesewas: number,
  daysAgo = 0,
) {
  seq++;
  const total = String(pesewas);
  const record: SaleRecord2Wire = {
    customerId,
    kind: "AMOUNT_ONLY",
    lines: [],
    note: "On credit",
    number: `H2-${String(400_000 + seq)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [
      { amount: total, id: newId(), method: "CREDIT", reference: null },
    ],
    total,
  };
  const pushed = await phoneOf(shop)
    .post("/sync/push", {
      ops: [
        {
          occurredAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
          opId: newId(),
          payload: record,
          schemaVersion: 2,
          seq,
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
const flagsOf = async (shop: DemoShop, saleId: string) =>
  (
    await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: saleId } }),
    )
  ).flags;

describe("a customer's credit account", () => {
  it("adds up what was bought and paid, newest first, and knows how old the debt is", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = phoneOf(shop);
    const ama = await customerOf(shop, phone);
    await onCredit(shop, ama.id, 5000, 40);
    const second = await onCredit(shop, ama.id, 3000, 10);
    // Cash for the first sale and a little more: payments settle the oldest first.
    const pay = { amount: "6000", id: newId(), note: " cash  at the shop " };
    await phone.post(at(shop, `/${ama.id}/payments`), pay).expect(201);
    // Recorded twice, it is one payment.
    const paid = (
      await phone.post(at(shop, `/${ama.id}/payments`), pay).expect(201)
    ).body as CreditAccount;
    expect(paid.balance).toBe("2000");
    expect(
      paid.entries.map((entry) => [entry.type, entry.amount, entry.verified]),
    ).toEqual([
      ["PAYMENT", "-6000", false],
      ["CHARGE", "3000", false],
      ["CHARGE", "5000", false],
    ]);
    expect(paid.entries[0]).toMatchObject({ note: "cash at the shop" });
    expect(paid.entries[0]?.by).not.toBeNull();
    expect(paid.entries[1]?.sale?.id).toBe(second.saleId);
    // What is still owed is from the second sale, ten days old.
    const days = Math.round(
      (Date.now() - Date.parse(paid.owingSince ?? "")) / 86_400_000,
    );
    expect(days).toBe(10);
    // Paying all of it leaves nothing owing, and no age.
    const clear = (
      await phone
        .post(at(shop, `/${ama.id}/payments`), { amount: "2000", id: newId() })
        .expect(201)
    ).body as CreditAccount;
    expect(clear).toMatchObject({ balance: "0", owingSince: null });
    // More than is owed is taken as it happened: the shop then owes her.
    const over = (
      await phone
        .post(at(shop, `/${ama.id}/payments`), { amount: "500", id: newId() })
        .expect(201)
    ).body as CreditAccount;
    expect(over.balance).toBe("-500");
    const book = (
      await phone.get(at(shop, "/credit-book?show=OWED")).expect(200)
    ).body as CreditBook;
    expect(book.customers.map((row) => [row.id, row.balance])).toEqual([
      [ama.id, "-500"],
    ]);
    expect(book.total).toBe("-500");
    expect(
      (
        await phone.post(at(shop, `/${ama.id}/payments`), {
          amount: "0",
          id: newId(),
        })
      ).status,
    ).toBe(400);
  });

  it("takes cash a phone recorded with no network, once, dated when it was taken", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = phoneOf(shop);
    const ama = await customerOf(shop, phone);
    await onCredit(shop, ama.id, 5000, 3);
    const taken = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const op = {
      occurredAt: taken,
      opId: newId(),
      payload: { amount: "1500", customerId: ama.id, id: newId() },
      schemaVersion: 1,
      seq: ++seq,
      type: "credit.repayment",
    };
    const push = async () =>
      (
        (await phone.post("/sync/push", { ops: [op] }).expect(200)).body as {
          results: SyncOpResult[];
        }
      ).results[0];
    expect(await push()).toMatchObject({ status: "APPLIED" });
    expect(await push()).toMatchObject({ status: "DUPLICATE" });
    const seen = await account(shop, phone, ama.id);
    expect(seen.balance).toBe("3500");
    expect(seen.entries[0]).toMatchObject({
      amount: "-1500",
      at: taken,
      type: "PAYMENT",
      verified: false,
    });
    // An amount that is not one is refused, and stays refused.
    const bad = {
      ...op,
      opId: newId(),
      payload: { amount: "0", customerId: ama.id, id: newId() },
      seq: ++seq,
    };
    expect(
      (
        (await phone.post("/sync/push", { ops: [bad] }).expect(200)).body as {
          results: SyncOpResult[];
        }
      ).results[0],
    ).toMatchObject({ status: "REJECTED" });
  });
});

describe("limits, due dates and writing off", () => {
  it("says on a sale that it took the customer over their limit, and never refuses it", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = phoneOf(shop);
    const ama = await customerOf(shop, phone);
    const terms = (
      await phone
        .put(at(shop, `/${ama.id}/credit-terms`), {
          dueOn: "2030-01-31",
          limit: "5000",
        })
        .expect(200)
    ).body as CreditAccount;
    expect(terms).toMatchObject({ dueOn: "2030-01-31", limit: "5000" });
    const within = await onCredit(shop, ama.id, 5000);
    expect(await flagsOf(shop, within.saleId)).toEqual([]);
    const beyond = await onCredit(shop, ama.id, 100);
    expect(await flagsOf(shop, beyond.saleId)).toEqual(["CREDIT_OVER_LIMIT"]);
    expect((await account(shop, phone, ama.id)).balance).toBe("5100");
    // No limit, no flag; and terms can be taken away again.
    await phone
      .put(at(shop, `/${ama.id}/credit-terms`), { dueOn: null, limit: null })
      .expect(200);
    const free = await onCredit(shop, ama.id, 9000);
    expect(await flagsOf(shop, free.saleId)).toEqual([]);
    expect(
      (
        await phone.put(at(shop, `/${ama.id}/credit-terms`), {
          dueOn: "31 January",
          limit: "5000",
        })
      ).status,
    ).toBe(400);
  });

  it("forgives no more than is owed, once, with why", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = phoneOf(shop);
    const ama = await customerOf(shop, phone);
    await onCredit(shop, ama.id, 5000);
    const path = at(shop, `/${ama.id}/write-off`);
    const tooMuch = await phone.post(path, {
      amount: "5001",
      id: newId(),
      reason: "She moved away",
    });
    expect([tooMuch.status, code(tooMuch)]).toEqual([400, "VALIDATION_FAILED"]);
    const body = {
      amount: "2000",
      id: newId(),
      reason: "Agreed to forgive part",
    };
    await phone.post(path, body).expect(200);
    const after = (await phone.post(path, body).expect(200))
      .body as CreditAccount;
    expect(after.balance).toBe("3000");
    expect(after.entries[0]).toMatchObject({
      amount: "-2000",
      note: "Agreed to forgive part",
      type: "WRITE_OFF",
    });
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "credit.written_off", resourceId: ama.id },
    });
    expect(audit.reason).toBe("Agreed to forgive part");
  });

  it("lets sellers take cash, managers set terms and write off, and nobody else's customers be read", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop, shop.owner.as);
    const cashier = await shop.join("CASHIER");
    const keeper = await shop.join("STOCK_KEEPER");
    const manager = await shop.join("MANAGER");
    const credit = (who: TestMember, rest: string) =>
      `${who.path}/customers/${ama.id}${rest}`;
    const pay = { amount: "100", id: newId() };
    await cashier.as.post(credit(cashier, "/payments"), pay).expect(201);
    expect(
      (await keeper.as.post(credit(keeper, "/payments"), pay)).status,
    ).toBe(403);
    expect((await keeper.as.get(credit(keeper, "/credit"))).status).toBe(403);
    const terms = { dueOn: null, limit: "1000" };
    expect(
      (await cashier.as.put(credit(cashier, "/credit-terms"), terms)).status,
    ).toBe(403);
    await manager.as.put(credit(manager, "/credit-terms"), terms).expect(200);
    const off = { amount: "1", id: newId(), reason: "Rounding" };
    expect(
      (await cashier.as.post(credit(cashier, "/write-off"), off)).status,
    ).toBe(403);
    const other = await shopWithOwner(app);
    expect(
      (await other.owner.as.get(`${shop.path}/customers/${ama.id}/credit`))
        .status,
    ).toBe(404);
    expect(
      (await other.owner.as.get(`${other.path}/customers/${ama.id}/credit`))
        .status,
    ).toBe(404);
  });
});

describe("the credit book", () => {
  it("lists who owes, the largest first, with the age of each debt and the total", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = phoneOf(shop);
    const [ama, kofi, esi] = [
      await customerOf(shop, phone, "Ama"),
      await customerOf(shop, phone, "Kofi"),
      await customerOf(shop, phone, "Esi"),
    ];
    await onCredit(shop, ama.id, 3000, 5);
    await onCredit(shop, kofi.id, 9000, 70);
    const book = (await phone.get(at(shop, "/credit-book")).expect(200))
      .body as CreditBook;
    expect(book.customers.map((row) => [row.name, row.balance])).toEqual([
      ["Kofi", "9000"],
      ["Ama", "3000"],
    ]);
    expect(book).toMatchObject({ more: false, total: "12000" });
    const age = (iso: null | string) =>
      Math.round((Date.now() - Date.parse(iso ?? "")) / 86_400_000);
    expect(book.customers.map((row) => age(row.owingSince))).toEqual([70, 5]);
    expect(esi.id).not.toBe(ama.id);
  });

  it("opens with what customers already owed, from the sheet", async () => {
    const shop = await shopWithOwner(app);
    const [esi, yaw] = [newPhone(), newPhone()];
    const csv = [
      "name,phone,owes",
      `Esi,${esi},"1,250.50"`,
      `Yaw,${yaw},`,
      `Bad,${newPhone()},lots`,
    ].join("\r\n");
    const done = (
      await shop.owner.as
        .post(`${shop.path}/customers/import?attested=1`)
        .set("Content-Type", "text/csv")
        .send(csv)
        .expect(200)
    ).body as CustomerImportPlan;
    expect(done).toMatchObject({
      added: 2,
      problems: [
        { line: 4, message: "What they owe is not an amount, such as 120.50." },
      ],
    });
    const book = (
      await shop.owner.as.get(`${shop.path}/customers/credit-book`).expect(200)
    ).body as CreditBook;
    expect(book.customers.map((row) => [row.name, row.balance])).toEqual([
      ["Esi", "125050"],
    ]);
    const esiAccount = (
      await shop.owner.as
        .get(`${shop.path}/customers/${book.customers[0]?.id ?? ""}/credit`)
        .expect(200)
    ).body as CreditAccount;
    expect(
      esiAccount.entries.map((entry) => [entry.type, entry.amount]),
    ).toEqual([["OPENING", "125050"]]);
    expect(esiAccount.owingSince).not.toBeNull();
  });
});

describe("INVARIANT (INV-11): a balance equals the sum of its entries", () => {
  it("holds after everything the book does, and a balance changed behind it is raised", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = phoneOf(shop);
    const ama = await customerOf(shop, phone);
    await onCredit(shop, ama.id, 5000);
    await phone
      .post(at(shop, `/${ama.id}/payments`), { amount: "1200", id: newId() })
      .expect(201);
    await phone
      .post(at(shop, `/${ama.id}/write-off`), {
        amount: "300",
        id: newId(),
        reason: "Rounded down",
      })
      .expect(200);
    const drift = () =>
      opsDb.$queryRaw<{ id: string }[]>`
        SELECT k.id FROM customer k
        LEFT JOIN credit_entry e
          ON e.business_id = k.business_id AND e.customer_id = k.id
        WHERE k.business_id = ${shop.businessId}::uuid
        GROUP BY k.id, k.balance
        HAVING k.balance <> COALESCE(SUM(e.amount), 0)`;
    expect(await drift()).toEqual([]);
    expect((await account(shop, phone, ama.id)).balance).toBe("3500");

    // Someone changes the balance behind the book's back.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.customer.update({
        data: { balance: 9999n },
        where: {
          businessId_id: { businessId: shop.businessId, id: ama.id },
        },
      });
    });
    const alerts = vi
      .spyOn(logging, "alert")
      .mockImplementation(() => undefined);
    // Other tests' fixtures may not balance either: this one must be among them.
    expect(await checkCredit()).toBeGreaterThan(0);
    expect(await drift()).toEqual([{ id: ama.id }]);
    alerts.mockRestore();
    // Nothing was corrected.
    expect((await account(shop, phone, ama.id)).balance).toBe("9999");
  });
});
