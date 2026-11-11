import {
  type ConsentView,
  type CustomerImportPlan,
  type CustomerRecord,
  type CustomerRow,
  newId,
  type StopView,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import {
  shopWithOwner,
  type TestMember,
  type TestShop,
} from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { stopMessages, stopTokenOf } from "./consent.usecase";

/*
 * Consent to marketing messages (design 7.18, build plan 6.3): an explicit
 * act opts a customer in, with the wording they agreed to; withdrawing
 * takes effect at once (INV-10) and a sheet never overrides it; every act
 * is an event that is only ever added.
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

async function customerOf(shop: TestShop, extra: object = {}) {
  const body = { id: newId(), name: "Ama Mensah", phone: newPhone(), ...extra };
  await shop.owner.as.post(`${shop.path}/customers`, body).expect(201);
  return body;
}
const read = async (who: TestMember, id: string) =>
  (await who.as.get(`${who.path}/customers/${id}`).expect(200))
    .body as CustomerRecord;
const say = (who: TestMember, id: string, body: object) =>
  who.as.post(`${who.path}/customers/${id}/consent`, body);
const eventsOf = (shop: TestShop, customerId: string) =>
  withTenant(shop.businessId, async (tx) =>
    (
      await tx.consentEvent.findMany({
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
        where: { customerId },
      })
    ).map(
      (one) =>
        `${one.granted ? "granted" : "withdrawn"} ${one.source} ${String(one.wordingVersion)}`,
    ),
  );
const agreeing = async (who: TestMember) =>
  (
    (await who.as.get(`${who.path}/customers?messages=1`).expect(200)).body as {
      customers: CustomerRow[];
    }
  ).customers.map((row) => row.id);
const tokenOf = (shop: TestShop, customerId: string) =>
  withTenant(shop.businessId, (tx) =>
    stopTokenOf(tx, shop.businessId, customerId),
  );

describe("what staff record a customer said", () => {
  it("opts them in with the wording they agreed to, and out when they ask to stop", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const ama = await customerOf(shop);
    expect((await read(cashier, ama.id)).consent).toEqual({
      at: null,
      by: null,
      source: null,
      state: "NONE",
    });
    expect(await agreeing(cashier)).toEqual([]);
    const agreed = { agreed: true, id: newId(), wordingVersion: 1 };
    const granted = (await say(cashier, ama.id, agreed).expect(200))
      .body as ConsentView;
    expect(granted).toMatchObject({
      by: "cashier",
      source: "STAFF",
      state: "GRANTED",
    });
    // Recorded twice, it is one event.
    await say(cashier, ama.id, agreed).expect(200);
    expect(await eventsOf(shop, ama.id)).toEqual(["granted STAFF 1"]);
    expect(await agreeing(cashier)).toEqual([ama.id]);
    // Agreeing names what was agreed to.
    expect(
      (
        await say(cashier, ama.id, {
          agreed: true,
          id: newId(),
          wordingVersion: null,
        })
      ).status,
    ).toBe(400);

    // She asks at the counter to stop: at once she is in no messages list.
    const stopped = (
      await say(cashier, ama.id, {
        agreed: false,
        id: newId(),
        wordingVersion: null,
      }).expect(200)
    ).body as ConsentView;
    expect(stopped).toMatchObject({ source: "STAFF", state: "WITHDRAWN" });
    expect(await agreeing(cashier)).toEqual([]);
    expect(await eventsOf(shop, ama.id)).toEqual([
      "granted STAFF 1",
      "withdrawn STAFF null",
    ]);
  });

  it("is not for a stock keeper, another business, or a customer who was forgotten", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop);
    const agreed = { agreed: true, id: newId(), wordingVersion: 1 };
    const keeper = await shop.join("STOCK_KEEPER");
    expect((await say(keeper, ama.id, agreed)).status).toBe(403);
    const other = await shopWithOwner(app);
    expect(
      (
        await other.owner.as.post(
          `${shop.path}/customers/${ama.id}/consent`,
          agreed,
        )
      ).status,
    ).toBe(404);
    expect((await say(other.owner, ama.id, agreed)).status).toBe(404);
  });

  it("records agreement given as a customer is added, once", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop, { consent: { wordingVersion: 1 } });
    // The same customer sent again adds no second event.
    await shop.owner.as.post(`${shop.path}/customers`, ama).expect(201);
    expect(await eventsOf(shop, ama.id)).toEqual(["granted STAFF 1"]);
    expect((await read(shop.owner, ama.id)).consent.state).toBe("GRANTED");
    // Added with nothing said, nobody is opted in.
    const kofi = await customerOf(shop, { name: "Kofi" });
    expect((await read(shop.owner, kofi.id)).consent.state).toBe("NONE");
  });
});

describe("a sheet of customers the owner vouched for", () => {
  it("opts in who it adds, and leaves alone who is already there", async () => {
    const shop = await shopWithOwner(app);
    const held = await customerOf(shop);
    // She is already a customer and has said stop.
    await say(shop.owner, held.id, {
      agreed: false,
      id: newId(),
      wordingVersion: null,
    }).expect(200);
    const esi = newPhone();
    const done = (
      await shop.owner.as
        .post(`${shop.path}/customers/import?attested=1`)
        .set("Content-Type", "text/csv")
        .send(`name,phone\r\nEsi,${esi}\r\nAma again,${held.phone}`)
        .expect(200)
    ).body as CustomerImportPlan;
    expect(done).toMatchObject({ added: 1, existing: 1 });
    const esiId = (await agreeing(shop.owner))[0] ?? "";
    expect(await eventsOf(shop, esiId)).toEqual(["granted IMPORT 1"]);
    expect((await read(shop.owner, esiId)).consent).toMatchObject({
      source: "IMPORT",
      state: "GRANTED",
    });
    // The sheet did not bring her back.
    expect((await read(shop.owner, held.id)).consent.state).toBe("WITHDRAWN");
    expect(await eventsOf(shop, held.id)).toEqual(["withdrawn STAFF null"]);
  });
});

describe("a customer's own stop link", () => {
  const open = async (token: string) =>
    (await request(app).get(`/v1/stop/${token}`).expect(200)).body as StopView;
  const press = async (token: string, action: "STOP" | "UNDO") =>
    (await request(app).post(`/v1/stop/${token}`).send({ action }).expect(200))
      .body as StopView;

  it("INVARIANT (INV-10): stops marketing at once, by a press and never by a look", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop, { consent: { wordingVersion: 1 } });
    const token = await tokenOf(shop, ama.id);
    expect(token).toMatch(/^[0-9A-Za-z]{22}$/);
    // The same token every time it is asked for.
    expect(await tokenOf(shop, ama.id)).toBe(token);

    // Opening the link, as a link scanner would, changes nothing.
    const seen = await open(token);
    expect(seen).toMatchObject({ canUndo: false, state: "GRANTED" });
    expect(seen.business.length).toBeGreaterThan(0);
    expect(await agreeing(shop.owner)).toEqual([ama.id]);

    expect(await press(token, "STOP")).toMatchObject({
      canUndo: true,
      state: "WITHDRAWN",
    });
    expect(await agreeing(shop.owner)).toEqual([]);
    // Pressed again, it is stopped once.
    await press(token, "STOP");
    expect(await eventsOf(shop, ama.id)).toEqual([
      "granted STAFF 1",
      "withdrawn STOP_LINK null",
    ]);
    // A slip of the thumb is undone, to what she had agreed to.
    expect(await press(token, "UNDO")).toMatchObject({
      canUndo: false,
      state: "GRANTED",
    });
    expect(await eventsOf(shop, ama.id)).toEqual([
      "granted STAFF 1",
      "withdrawn STOP_LINK null",
      "granted STOP_LINK 1",
    ]);
  });

  it("undoes only what it stopped a moment ago", async () => {
    const shop = await shopWithOwner(app);
    const ama = await customerOf(shop, { consent: { wordingVersion: 1 } });
    const token = await tokenOf(shop, ama.id);
    await press(token, "STOP");
    // Eleven minutes on, the link no longer undoes it.
    const later = new Date(Date.now() + 11 * 60_000);
    expect(await stopMessages(token, "UNDO", later)).toMatchObject({
      canUndo: false,
      state: "WITHDRAWN",
    });
    // Nor does it bring back someone staff recorded as stopped.
    const kofi = await customerOf(shop, { name: "Kofi" });
    await say(shop.owner, kofi.id, {
      agreed: false,
      id: newId(),
      wordingVersion: null,
    }).expect(200);
    const kofiToken = await tokenOf(shop, kofi.id);
    expect(await press(kofiToken, "UNDO")).toMatchObject({
      canUndo: false,
      state: "WITHDRAWN",
    });
  });

  it("opens nothing for a token that is nobody's, or is not a token", async () => {
    await request(app).get("/v1/stop/AAAAAAAAAAAAAAAAAAAAAA").expect(404);
    await request(app)
      .post("/v1/stop/AAAAAAAAAAAAAAAAAAAAAA")
      .send({ action: "STOP" })
      .expect(404);
    await request(app).get("/v1/stop/not-a-token").expect(400);
  });
});
