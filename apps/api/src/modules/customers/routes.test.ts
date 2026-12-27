import {
  type CustomerSaved,
  type CustomerView,
  newId,
  type SyncOpResult,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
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

const customer = (change: object = {}) => ({
  id: newId(),
  name: "Ama Mensah",
  phone: newPhone(),
  ...change,
});
const add = (who: TestMember, body: object) =>
  who.as.post(`${who.path}/customers`, body);
const list = async (who: TestMember, query = "") =>
  (
    (await who.as.get(`${who.path}/customers${query}`).expect(200)).body as {
      customers: CustomerView[];
    }
  ).customers;

describe("customers", () => {
  it("adds a customer under the id the phone made, with the number as Ghana writes it", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const body = customer({ name: "  Ama   Mensah ", phone: "024 123 4567" });
    // The number may already be someone's in another test's business: it is
    // one customer a business, not one a platform.
    const saved = (await add(cashier, body).expect(201)).body as CustomerSaved;

    expect(saved).toEqual({
      customer: { id: body.id, name: "Ama Mensah", phone: "+233241234567" },
      mergedInto: null,
    });
    expect(await list(shop.owner)).toEqual([
      { ...saved.customer, balance: "0" },
    ]);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "customer.created", resourceId: body.id },
    });
    // The trail says a customer was added, not what their number is.
    expect(JSON.stringify(audit)).not.toContain("241234567");
  });

  it("makes one customer of two ids with the same number, and hears a name change", async () => {
    const shop = await shopWithOwner(app);
    const first = customer();
    await add(shop.owner, first).expect(201);

    // Another phone added the same person while offline.
    const second = customer({ name: "Ama M.", phone: first.phone });
    const merged = (await add(shop.owner, second).expect(201))
      .body as CustomerSaved;
    expect(merged).toEqual({
      customer: { id: first.id, name: "Ama Mensah", phone: first.phone },
      mergedInto: first.id,
    });
    // Sent again, it is the same answer and still one customer.
    expect((await add(shop.owner, second).expect(201)).body).toEqual(merged);
    expect(await list(shop.owner)).toHaveLength(1);
    expect(
      await opsDb.customerAlias.count({
        where: { aliasId: second.id, customerId: first.id },
      }),
    ).toBe(1);

    // The id already known takes a new name; its number stays what it is.
    const renamed = (
      await add(shop.owner, { ...first, name: "Ama Mensah-Boateng" }).expect(
        201,
      )
    ).body as CustomerSaved;
    expect(renamed.customer.name).toBe("Ama Mensah-Boateng");
    const moved = (
      await add(shop.owner, { ...first, phone: newPhone() }).expect(201)
    ).body as CustomerSaved;
    expect(moved.customer.phone).toBe(first.phone);
  });

  it("is for those who sell, in their own business", async () => {
    const shop = await shopWithOwner(app);
    const keeper = await shop.join("STOCK_KEEPER");
    const other = await shopWithOwner(app);
    const ama = customer();
    await add(shop.owner, ama).expect(201);

    expect(code(await add(keeper, customer()).expect(403))).toBe("FORBIDDEN");
    expect(
      code(await keeper.as.get(`${shop.path}/customers`).expect(403)),
    ).toBe("FORBIDDEN");
    await other.owner.as.post(`${shop.path}/customers`, customer()).expect(404);
    await other.owner.as.get(`${shop.path}/customers`).expect(404);
    // The same number is a different customer of a different business.
    const theirs = (
      await add(other.owner, customer({ phone: ama.phone })).expect(201)
    ).body as CustomerSaved;
    expect(theirs.mergedInto).toBeNull();
    expect(await list(other.owner)).toHaveLength(1);
    expect(await list(shop.owner)).toHaveLength(1);
  });

  it("refuses a name or number that does not read", async () => {
    const shop = await shopWithOwner(app);
    await add(shop.owner, customer({ name: " " })).expect(400);
    await add(shop.owner, customer({ phone: "12345" })).expect(400);
    await add(shop.owner, customer({ id: "not-an-id" })).expect(400);
    await add(shop.owner, { ...customer(), notes: "x" }).expect(400);
    expect(await list(shop.owner)).toEqual([]);
  });

  it("finds by part of a name or of a number, fifty at a time", async () => {
    const shop = await shopWithOwner(app);
    await add(
      shop.owner,
      customer({ name: "Kofi Boateng", phone: "0559876543" }),
    ).expect(201);
    for (let n = 1; n <= 51; n++)
      await add(
        shop.owner,
        customer({ name: `Customer ${String(n).padStart(2, "0")}` }),
      ).expect(201);

    expect(
      (await list(shop.owner, "?search=BOAT")).map((row) => row.name),
    ).toEqual(["Kofi Boateng"]);
    expect(
      (await list(shop.owner, "?search=055%20987")).map((row) => row.name),
    ).toEqual(["Kofi Boateng"]);
    for (const typed of ["233559876543", "+233559876543", "+233 0559876543"])
      expect(
        (await list(shop.owner, `?search=${encodeURIComponent(typed)}`)).map(
          (row) => row.name,
        ),
      ).toEqual(["Kofi Boateng"]);
    const first = (
      await shop.owner.as.get(`${shop.path}/customers`).expect(200)
    ).body as { customers: CustomerView[]; next: null | string };
    expect(first.customers).toHaveLength(50);
    expect(await list(shop.owner, `?after=${first.next ?? ""}`)).toHaveLength(
      2,
    );
  });
});

describe("a customer added on a phone with no network", () => {
  let seq = 0;
  const push = (shop: DemoShop, payload: object, opId = newId()) =>
    request(app)
      .post("/v1/sync/push")
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .send({
        ops: [
          {
            occurredAt: new Date().toISOString(),
            opId,
            payload,
            schemaVersion: 1,
            seq: ++seq,
            type: "customer.upsert",
          },
        ],
      });
  const result = async (sent: ReturnType<typeof push>) =>
    ((await sent.expect(200)).body as { results: SyncOpResult[] }).results[0];

  it("is added when the phone pushes it, once however often it is pushed", async () => {
    const shop = await createDemoShop(opsDb);
    const ama = customer();
    const opId = newId();

    expect(await result(push(shop, ama, opId))).toEqual({
      opId,
      status: "APPLIED",
    });
    expect(await result(push(shop, ama, opId))).toEqual({
      opId,
      status: "DUPLICATE",
    });
    expect(
      await opsDb.customer.count({ where: { businessId: shop.businessId } }),
    ).toBe(1);
  });

  it("is merged into the customer another phone added first, and a retry hears so again", async () => {
    const shop = await createDemoShop(opsDb);
    const first = customer();
    await result(push(shop, first));
    const second = customer({ name: "Ama M.", phone: first.phone });
    const opId = newId();

    expect(await result(push(shop, second, opId))).toEqual({
      mergedInto: first.id,
      opId,
      status: "APPLIED",
    });
    // The answer was lost on the way: asked again, the phone hears the same.
    expect(await result(push(shop, second, opId))).toEqual({
      mergedInto: first.id,
      opId,
      status: "DUPLICATE",
    });
  });

  it("is refused when it does not read, and held when the member signed in may no longer add customers", async () => {
    const shop = await createDemoShop(opsDb);
    expect(
      await result(push(shop, customer({ phone: "12345" }))),
    ).toMatchObject({
      code: "VALIDATION_FAILED",
      status: "REJECTED",
    });
    await opsDb.membership.update({
      data: { role: "STOCK_KEEPER" },
      where: {
        businessId_id: { businessId: shop.businessId, id: shop.membershipId },
      },
    });
    expect(await result(push(shop, customer()))).toMatchObject({
      code: "FORBIDDEN",
      status: "HELD",
    });
    expect(
      await opsDb.customer.count({ where: { businessId: shop.businessId } }),
    ).toBe(0);
  });

  it("keeps two phones adding the same number at the same moment to one customer", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = newPhone();
    const [a, b] = await Promise.all([
      result(push(shop, customer({ phone }))),
      result(push(shop, customer({ phone }))),
    ]);
    expect([a?.status, b?.status]).toEqual(["APPLIED", "APPLIED"]);
    expect([a?.mergedInto, b?.mergedInto].filter(Boolean)).toHaveLength(1);
    expect(
      await opsDb.customer.count({ where: { businessId: shop.businessId } }),
    ).toBe(1);
  });
});
