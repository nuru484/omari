import {
  type CustomerImportPlan,
  type CustomerRecord,
  type CustomerRow,
  newId,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, newPhone } from "../../../test/person";
import {
  shopWithOwner,
  stepUp,
  type TestMember,
  type TestShop,
} from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * A customer's record (design 7.17, build plan 6.1): who they are, what
 * they owe and bought, notes; the list taken out and brought in by the
 * owner; and forgetting a customer who asks to be.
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

/** A customer the shop has, added by its owner. */
async function customerOf(shop: TestShop, name = "Ama Mensah") {
  const body = { id: newId(), name, phone: newPhone() };
  await shop.owner.as.post(`${shop.path}/customers`, body).expect(201);
  return body;
}
const read = async (who: TestMember, id: string) =>
  (await who.as.get(`${who.path}/customers/${id}`).expect(200))
    .body as CustomerRecord;
const list = async (who: TestMember, query = "") =>
  (
    (await who.as.get(`${who.path}/customers${query}`).expect(200)).body as {
      customers: CustomerRow[];
    }
  ).customers;
/** What a customer owes, set behind the credit book's back for a test. */
const owes = (shop: TestShop, id: string, balance: bigint) =>
  ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
    await tx.customer.update({
      data: { balance },
      where: { businessId_id: { businessId: shop.businessId, id } },
    });
  });

describe("a customer's record", () => {
  it("shows who they are and what was written about them, and takes a note once", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const ama = await customerOf(shop);
    expect(await read(cashier, ama.id)).toMatchObject({
      anonymised: false,
      balance: "0",
      id: ama.id,
      name: "Ama Mensah",
      notes: [],
      purchases: [],
      sales: 0,
      spent: "0",
    });
    const note = { id: newId(), text: "  Prefers   the large tin. " };
    const path = `${shop.path}/customers/${ama.id}/notes`;
    await cashier.as.post(path, note).expect(201);
    const noted = (await cashier.as.post(path, note).expect(201))
      .body as CustomerRecord;
    expect(noted.notes).toHaveLength(1);
    expect(noted.notes[0]).toMatchObject({
      by: "cashier",
      text: "Prefers the large tin.",
    });
    expect(
      (await cashier.as.post(path, { id: newId(), text: " " })).status,
    ).toBe(400);
    // A stock keeper has no business with customers; nor has another shop.
    const keeper = await shop.join("STOCK_KEEPER");
    expect(
      (await keeper.as.get(`${shop.path}/customers/${ama.id}`)).status,
    ).toBe(403);
    const other = await shopWithOwner(app);
    expect(
      (await other.owner.as.get(`${shop.path}/customers/${ama.id}`)).status,
    ).toBe(404);
    expect(
      (await other.owner.as.get(`${other.path}/customers/${ama.id}`)).status,
    ).toBe(404);
  });

  it("puts a name or a number right, and keeps one customer a number", async () => {
    const shop = await shopWithOwner(app);
    const [ama, kofi] = [
      await customerOf(shop),
      await customerOf(shop, "Kofi"),
    ];
    const phone = newPhone();
    const edited = (
      await shop.owner.as
        .put(`${shop.path}/customers/${ama.id}`, {
          name: " Ama  Owusu ",
          phone,
        })
        .expect(200)
    ).body as CustomerRecord;
    expect(edited).toMatchObject({ name: "Ama Owusu", phone });
    const clash = await shop.owner.as.put(`${shop.path}/customers/${kofi.id}`, {
      name: "Kofi",
      phone,
    });
    expect([clash.status, code(clash)]).toEqual([409, "CONFLICT"]);
    expect(
      (
        await shop.owner.as.put(`${shop.path}/customers/${kofi.id}`, {
          name: "Kofi",
          phone: "12345",
        })
      ).status,
    ).toBe(400);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "customer.changed", resourceId: ama.id },
    });
    // The trail says the number changed, not to what.
    expect(audit.after).toEqual({ name: "Ama Owusu", numberChanged: true });
    expect(JSON.stringify(audit)).not.toContain(phone.slice(4));
  });

  it("lists what each owes, and only who owes when asked", async () => {
    const shop = await shopWithOwner(app);
    const [ama, kofi] = [
      await customerOf(shop),
      await customerOf(shop, "Kofi"),
    ];
    await owes(shop, kofi.id, 2500n);
    expect(
      (await list(shop.owner)).map((row) => [row.name, row.balance]),
    ).toEqual([
      ["Ama Mensah", "0"],
      ["Kofi", "2500"],
    ]);
    expect((await list(shop.owner, "?owing=1")).map((row) => row.id)).toEqual([
      kofi.id,
    ]);
    expect(ama.id).not.toBe(kofi.id);
  });

  it("shows what they bought", async () => {
    const shop = await createDemoShop(opsDb);
    const owner = caller(app, {
      Authorization: `Bearer ${shop.deviceToken}`,
      "X-App-Version": "1.0.0",
    });
    const customerId = newId();
    await owner
      .post(`/businesses/${shop.businessId}/customers`, {
        id: customerId,
        name: "Ama Mensah",
        phone: newPhone(),
      })
      .expect(201);
    const record: SaleRecord2Wire = {
      customerId,
      kind: "BASKET",
      lines: [
        {
          count: "2000",
          discount: "0",
          factor: "1000",
          id: newId(),
          lineTotal: "9000",
          name: "Milo 400g",
          unitId: null,
          unitPrice: "4500",
          variantId: shop.variantId,
        },
      ],
      note: null,
      number: "Q1-500001",
      overrideId: null,
      saleId: newId(),
      tenders: [
        { amount: "9000", id: newId(), method: "CASH", reference: null },
      ],
      total: "9000",
    };
    const pushed = await owner
      .post("/sync/push", {
        ops: [
          {
            occurredAt: new Date().toISOString(),
            opId: newId(),
            payload: record,
            schemaVersion: 2,
            seq: 1,
            type: "sale.record",
          },
        ],
      })
      .expect(200);
    expect(
      (pushed.body as { results: SyncOpResult[] }).results[0],
    ).toMatchObject({ status: "APPLIED" });
    const seen = (
      await owner
        .get(`/businesses/${shop.businessId}/customers/${customerId}`)
        .expect(200)
    ).body as CustomerRecord;
    expect(seen).toMatchObject({ sales: 1, spent: "9000" });
    expect(seen.purchases).toEqual([
      expect.objectContaining({
        id: record.saleId,
        number: "Q1-500001",
        status: "COMPLETED",
        total: "9000",
      }),
    ]);
  });
});

describe("taking the customer list out", () => {
  it("is the owner's, after a fresh code, as a sheet a spreadsheet opens safely", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop);
    await customerOf(shop, "=HYPERLINK(1)");
    await owes(shop, ama.id, 12_50n);
    const path = `${shop.path}/customers/export`;
    const manager = await shop.join("MANAGER");
    expect((await manager.as.post(path)).status).toBe(403);
    const early = await shop.owner.as.post(path);
    expect([early.status, code(early)]).toEqual([403, "STEP_UP_REQUIRED"]);
    await stepUp(shop.owner);
    const sheet = await shop.owner.as.post(path).expect(200);
    expect(sheet.headers["content-type"]).toContain("text/csv");
    const lines = sheet.text.trim().split("\r\n");
    expect(lines[0]).toBe("name,phone,owes");
    const rows = lines.slice(1);
    // A name that a spreadsheet would run as a formula is made plain text.
    expect(
      rows.some((row) =>
        /^'=HYPERLINK\(1\),0\d\d \d{3} \d{4},0\.00$/.test(row),
      ),
    ).toBe(true);
    expect(
      rows.some((row) => /^Ama Mensah,0\d\d \d{3} \d{4},12\.50$/.test(row)),
    ).toBe(true);
    expect(rows).toHaveLength(2);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "customer.exported", businessId: shop.businessId },
    });
    expect(audit.after).toEqual({ customers: 2 });
  });
});

describe("bringing a sheet of customers in", () => {
  it("starts from a template that reads back with nothing wrong", async () => {
    const shop = await shopWithOwner(app);
    const template = await shop.owner.as
      .get(`${shop.path}/customers/import/template`)
      .expect(200);
    expect(template.headers["content-disposition"]).toContain("attachment");
    const plan = (
      await shop.owner.as
        .post(`${shop.path}/customers/import/preview`)
        .set("Content-Type", "text/csv")
        .send(template.text)
        .expect(200)
    ).body as CustomerImportPlan;
    expect(plan).toEqual({ existing: 0, problems: [], valid: 2 });
    const cashier = await shop.join("CASHIER");
    await cashier.as.get(`${shop.path}/customers/import/template`).expect(403);
  });

  it("looks first, adds only with the owner's word, and leaves who is already there", async () => {
    const shop = await shopWithOwner(app);
    const held = await customerOf(shop);
    const [esi, yaw] = [newPhone(), newPhone()];
    const csv = [
      "Name,Phone",
      `Esi Boateng,${esi}`,
      `Already here,${held.phone}`,
      "",
      "No number,",
      `Esi again,${esi}`,
      `,${newPhone()}`,
      `"Yaw, the tailor",${yaw.replace("+233", "0")}`,
    ].join("\r\n");
    const send = (who: TestMember, rest: string) =>
      who.as
        .post(`${shop.path}/customers/import${rest}`)
        .set("Content-Type", "text/csv")
        .send(csv);
    const manager = await shop.join("MANAGER");
    expect((await send(manager, "/preview")).status).toBe(403);

    const plan = (await send(shop.owner, "/preview").expect(200))
      .body as CustomerImportPlan;
    expect(plan).toEqual({
      existing: 1,
      problems: [
        { line: 5, message: "The phone is not a Ghanaian number." },
        { line: 6, message: "The number is in the sheet twice." },
        {
          line: 7,
          message: "The name is missing, or longer than 120 letters.",
        },
      ],
      valid: 2,
    });
    expect(await list(shop.owner)).toHaveLength(1);
    // Not without the owner's word that they agreed.
    expect((await send(shop.owner, "")).status).toBe(400);
    const done = (await send(shop.owner, "?attested=1").expect(200))
      .body as CustomerImportPlan;
    expect(done.added).toBe(2);
    expect((await list(shop.owner)).map((row) => row.name)).toEqual([
      "Ama Mensah",
      "Esi Boateng",
      "Yaw, the tailor",
    ]);
    // Sent again, everyone is already there.
    expect(
      (
        (await send(shop.owner, "?attested=1").expect(200))
          .body as CustomerImportPlan
      ).added,
    ).toBe(0);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      orderBy: { id: "asc" },
      where: { action: "customer.imported", businessId: shop.businessId },
    });
    expect(audit.after).toEqual({ added: 2, attested: true, owing: 0 });
    const empty = await shop.owner.as
      .post(`${shop.path}/customers/import/preview`)
      .set("Content-Type", "text/csv")
      .send("first,second\r\nx,y");
    expect((empty.body as CustomerImportPlan).problems[0]?.line).toBe(1);
  });
});

describe("forgetting a customer", () => {
  it("takes the name, the number and the notes, and keeps the money that moved", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop);
    await shop.owner.as
      .post(`${shop.path}/customers/${ama.id}/notes`, {
        id: newId(),
        text: "Lives near the lorry station.",
      })
      .expect(201);
    const path = `${shop.path}/customers/${ama.id}/forget`;
    const body = { reason: "She asked to be removed" };
    const manager = await shop.join("MANAGER");
    expect((await manager.as.post(path, body)).status).toBe(403);
    expect(code(await shop.owner.as.post(path, body))).toBe("STEP_UP_REQUIRED");
    await stepUp(shop.owner);
    // Not while she still owes: that is settled or written off first.
    await owes(shop, ama.id, 500n);
    const owing = await shop.owner.as.post(path, body);
    expect([owing.status, code(owing)]).toEqual([409, "CONFLICT"]);
    await owes(shop, ama.id, 0n);

    const gone = (await shop.owner.as.post(path, body).expect(200))
      .body as CustomerRecord;
    expect(gone).toMatchObject({
      anonymised: true,
      name: "Customer removed",
      notes: [],
    });
    expect(gone.phone).not.toBe(ama.phone);
    // Forgotten twice, it is once; she is in no list, and cannot be changed.
    await shop.owner.as.post(path, body).expect(200);
    expect(await list(shop.owner)).toEqual([]);
    expect(
      (
        await shop.owner.as.put(`${shop.path}/customers/${ama.id}`, {
          name: "Ama",
          phone: ama.phone,
        })
      ).status,
    ).toBe(409);
    const kept = await withTenant(shop.businessId, (tx) =>
      tx.customer.findFirstOrThrow({ where: { id: ama.id } }),
    );
    expect(`${kept.name} ${kept.phone}`).not.toContain(ama.phone.slice(4));
    expect(kept.anonymisedAt).not.toBeNull();
    const audits = await opsDb.auditEvent.findMany({
      where: { action: "customer.forgotten", resourceId: ama.id },
    });
    expect(audits.map((one) => one.reason)).toEqual([
      "She asked to be removed",
    ]);
    // Her number is free for someone new.
    await shop.owner.as
      .post(`${shop.path}/customers`, {
        id: newId(),
        name: "New Ama",
        phone: ama.phone,
      })
      .expect(201);
  });
});
