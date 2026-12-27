import type { AppSession, DeviceView } from "@omari/core";

import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, lastCode } from "../../../test/person";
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

const register = (who: TestMember, branchId: string, name = "Counter phone") =>
  who.as.post(`${who.path}/devices`, { branchId, name });

/** What the phone itself does: reach the sync gate with its session. */
const pull = (who: TestMember) => who.as.get("/sync/pull");

const device = async (response: Promise<{ body: unknown }>) =>
  (await response).body as DeviceView;

const branchOf = async (shop: TestShop, name: string) =>
  (
    (
      await shop.owner.as
        .post(`${shop.path}/branches`, { location: "Kaneshie", name })
        .expect(201)
    ).body as { id: string }
  ).id;

describe("registering a phone", () => {
  it("makes the Owner's own phone active at once, with a code for its sale numbers", async () => {
    const shop = await shopWithOwner(app);

    const registered = await device(
      register(shop.owner, shop.branchId).expect(201),
    );

    expect(registered).toMatchObject({
      branchId: shop.branchId,
      name: "Counter phone",
      status: "ACTIVE",
      thisPhone: true,
    });
    expect(registered.code).toMatch(/^[A-HJ-NP-Z][2-9]$/);
    await pull(shop.owner).expect(200);
    expect((await shop.owner.as.get("/me/device").expect(200)).body).toEqual({
      device: {
        branchId: shop.branchId,
        businessId: shop.businessId,
        code: registered.code,
        id: registered.id,
        name: "Counter phone",
        status: "ACTIVE",
      },
    });
    const events = await opsDb.deviceEvent.findMany({
      where: { deviceId: registered.id },
    });
    expect(events).toMatchObject([
      { actorId: shop.owner.membershipId, kind: "REGISTERED" },
    ]);
    expect(
      await opsDb.outboxEvent.count({
        where: { aggregateId: registered.id, type: "device.activated" },
      }),
    ).toBe(1);
  });

  it("answers the same registration when the phone asks again", async () => {
    const shop = await shopWithOwner(app);
    const first = await device(register(shop.owner, shop.branchId));

    const again = await device(register(shop.owner, shop.branchId, "Renamed"));

    expect(again.id).toBe(first.id);
    expect(
      await opsDb.device.count({ where: { businessId: shop.businessId } }),
    ).toBe(1);
  });

  it("puts any member's phone to work at once, and one that still waited from before", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");

    const mine = await device(register(cashier, shop.branchId).expect(201));
    expect(mine).toMatchObject({ status: "ACTIVE", thisPhone: true });
    await pull(cashier).expect(200);

    await ownerDb.$transaction([
      ownerDb.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`,
      ownerDb.device.updateMany({
        data: { status: "PENDING" },
        where: { id: mine.id },
      }),
    ]);
    expect(code(await pull(cashier).expect(403))).toBe("DEVICE_PENDING");
    expect(await device(register(cashier, shop.branchId))).toMatchObject({
      id: mine.id,
      status: "ACTIVE",
    });
    await pull(cashier).expect(200);
  });

  it("gives each phone of a business its own code", async () => {
    const shop = await shopWithOwner(app);
    const others = await Promise.all([
      shop.join("CASHIER"),
      shop.join("CASHIER"),
      shop.join("MANAGER"),
    ]);

    const codes = [
      (await device(register(shop.owner, shop.branchId))).code,
      ...(await Promise.all(
        others.map(
          async (who) => (await device(register(who, shop.branchId))).code,
        ),
      )),
    ];

    expect(new Set(codes).size).toBe(4);
  });

  it("refuses a phone that is set up for another business", async () => {
    const first = await shopWithOwner(app);
    const second = await shopWithOwner(app);
    await register(first.owner, first.branchId).expect(201);
    // The same person, on the same phone, also works at the second business.
    await opsDb.membership.create({
      data: {
        businessId: second.businessId,
        id: randomUUID(),
        personId: first.owner.personId,
        role: "CASHIER",
      },
    });

    const refused = await first.owner.as
      .post(`${second.path}/devices`, {
        branchId: second.branchId,
        name: "Borrowed",
      })
      .expect(409);

    expect(code(refused)).toBe("PHONE_IN_USE");
  });

  it("moves to another branch the member picks, keeping its code", async () => {
    const shop = await shopWithOwner(app);
    const second = await branchOf(shop, "Second");
    const first = await device(register(shop.owner, shop.branchId));
    const moved = await device(register(shop.owner, second));
    expect(moved).toMatchObject({
      branchId: second,
      code: first.code,
      id: first.id,
    });
    expect(
      (
        (await shop.owner.as.get("/me/device").expect(200)).body as {
          device: { branchId: string };
        }
      ).device.branchId,
    ).toBe(second);
    const cashier = await shop.join("CASHIER", { branchIds: [shop.branchId] });
    await register(cashier, shop.branchId).expect(201);
    expect(code(await register(cashier, second).expect(403))).toBe("FORBIDDEN");
  });

  it("stops with the person: suspended, they sell nowhere", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    await register(cashier, shop.branchId).expect(201);
    await pull(cashier).expect(200);
    await shop.owner.as
      .put(`${shop.path}/staff/${cashier.membershipId}/standing`, {
        status: "SUSPENDED",
      })
      .expect(204);
    await pull(cashier).expect(403);
    await register(cashier, shop.branchId).expect(403);
  });

  it("is let go by a business its new user has nothing to do with", async () => {
    const [first, second] = [
      await shopWithOwner(app),
      await shopWithOwner(app),
    ];
    const old = await device(register(first.owner, first.branchId));
    // The first owner's phone goes to the second, who signs in on it.
    const { installationHash } = await opsDb.device.findFirstOrThrow({
      select: { installationHash: true },
      where: { id: old.id },
    });
    await ownerDb.deviceSession.updateMany({
      data: { installationHash: installationHash ?? "" },
      where: { personId: second.owner.personId },
    });
    await register(second.owner, second.branchId).expect(201);
    expect(
      (await opsDb.device.findFirstOrThrow({ where: { id: old.id } })).status,
    ).toBe("REVOKED");
    await pull(second.owner).expect(200);
  });

  it("refuses a branch outside the member's own, a closed one, and another business's", async () => {
    const shop = await shopWithOwner(app);
    const elsewhere = await branchOf(shop, "Second");
    const closed = await branchOf(shop, "Closing");
    await shop.owner.as
      .post(`${shop.path}/branches/${closed}/close`)
      .expect(200);
    const cashier = await shop.join("CASHIER", { branchIds: [shop.branchId] });
    const other = await shopWithOwner(app);

    expect(code(await register(cashier, elsewhere).expect(403))).toBe(
      "FORBIDDEN",
    );
    await register(shop.owner, closed).expect(400);
    await register(shop.owner, other.branchId).expect(400);
    await register(cashier, shop.branchId).expect(201);
  });

  it("is only for the app: a browser has no phone to register", async () => {
    const shop = await shopWithOwner(app);
    const anyone = caller(app);
    const credentials = { password: "kofi1234", phone: shop.owner.phone };
    const signedIn = await anyone
      .post("/auth/web/sign-in", credentials)
      .expect(200);
    const cookie = (signedIn.get("Set-Cookie") ?? [])
      .map((line) => line.split(";")[0])
      .join("; ");
    const browser = caller(app, {
      Cookie: cookie,
      "X-CSRF-Token": (signedIn.body as { csrfToken: string }).csrfToken,
    });

    await browser
      .post(`${shop.path}/devices`, { branchId: shop.branchId, name: "Laptop" })
      .expect(400);
    expect((await browser.get("/me/device").expect(200)).body).toEqual({
      device: null,
    });
    // The same browser session does manage the business's phones.
    await browser.get(`${shop.path}/devices`).expect(200);
  });
});

describe("managing phones", () => {
  it("lists, renames and revokes; a revoked phone stops at its next contact", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const waiting = await device(register(cashier, shop.branchId));
    await pull(cashier).expect(200);

    const renamed = await device(
      shop.owner.as
        .put(`${shop.path}/devices/${waiting.id}`, { name: "Till 2" })
        .expect(200),
    );
    expect(renamed.name).toBe("Till 2");

    const revoked = await device(
      shop.owner.as
        .post(`${shop.path}/devices/${waiting.id}/revoke`)
        .expect(200),
    );

    expect(revoked.status).toBe("REVOKED");
    expect(code(await pull(cashier).expect(403))).toBe("DEVICE_REVOKED");
    expect((await cashier.as.get("/me/device")).body).toEqual({ device: null });
    const listed = (await shop.owner.as.get(`${shop.path}/devices`).expect(200))
      .body as { devices: DeviceView[] };
    expect(listed.devices).toMatchObject([
      { code: waiting.code, name: "Till 2", status: "REVOKED" },
    ]);
    const events = await opsDb.deviceEvent.findMany({
      orderBy: { at: "asc" },
      select: { kind: true },
      where: { deviceId: waiting.id },
    });
    expect(events.map((event) => event.kind)).toEqual([
      "REGISTERED",
      "RENAMED",
      "REVOKED",
    ]);

    // Their account is still good, so they set it up again themselves.
    const afresh = await device(register(cashier, shop.branchId).expect(201));
    expect(afresh.id).not.toBe(waiting.id);
    expect(afresh.status).toBe("ACTIVE");
    await pull(cashier).expect(200);
  });

  it("stops waiting for a lost phone's sales, and hears it again if it comes back", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const mine = await device(register(cashier, shop.branchId));
    const where = {
      businessId_id: { businessId: shop.businessId, id: mine.id },
    };
    await opsDb.device.update({
      data: { oldestQueuedAt: new Date(), queueLength: 7 },
      where,
    });
    const lost = `${shop.path}/devices/${mine.id}/lost`;
    await cashier.as.post(lost).expect(403);
    const other = (await shopWithOwner(app)).owner;
    await other.as.post(lost).expect(404);
    await other.as.post(`${other.path}/devices/${mine.id}/lost`).expect(404);

    await shop.owner.as.post(lost).expect(200);
    await shop.owner.as.post(lost).expect(200);
    expect(await opsDb.device.findUniqueOrThrow({ where })).toMatchObject({
      oldestQueuedAt: null,
      queueLength: 0,
      status: "ACTIVE",
    });
    // Written down once, though asked twice.
    expect(
      await opsDb.deviceEvent.count({
        where: { deviceId: mine.id, kind: "LOST" },
      }),
    ).toBe(1);
    await pull(cashier).expect(200);
  });

  it("is the owner's alone", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const manager = await shop.join("MANAGER");
    const mine = await device(register(cashier, shop.branchId));

    for (const who of [cashier, manager]) {
      await who.as.post(`${shop.path}/devices/${mine.id}/lost`).expect(403);
      await who.as.get(`${shop.path}/devices`).expect(403);
      await who.as.post(`${shop.path}/devices/${mine.id}/revoke`).expect(403);
    }
    await pull(cashier).expect(200);
  });

  it("answers not found to another business, and changes nothing", async () => {
    const shop = await shopWithOwner(app);
    const mine = await device(register(shop.owner, shop.branchId));
    const other = (await shopWithOwner(app)).owner;

    await other.as.get(`${shop.path}/devices`).expect(404);
    await other.as.post(`${shop.path}/devices/${mine.id}/revoke`).expect(404);
    // Its own business holds no such phone.
    await other.as.post(`${other.path}/devices/${mine.id}/revoke`).expect(404);

    await pull(shop.owner).expect(200);
  });
});

describe("the phone at the sync gate", () => {
  it("admits whichever active member is signed in on a registered phone", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const installationId = randomUUID();
    // The owner signs in on the shop's phone and registers it.
    const anyone = caller(app);
    const signIn = async (who: TestMember) => {
      const body = { installationId, password: "kofi1234", phone: who.phone };
      await ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${who.phone}`;
      await anyone.post("/auth/sign-in", body).expect(200);
      const done = await anyone
        .post("/auth/sign-in", { ...body, code: lastCode(who.phone) })
        .expect(200);
      return caller(app, {
        Authorization: `Bearer ${(done.body as AppSession).accessToken}`,
      });
    };
    const ownerOnPhone = await signIn(shop.owner);
    await ownerOnPhone
      .post(`${shop.path}/devices`, { branchId: shop.branchId, name: "Till" })
      .expect(201);

    // The cashier signs in on that same phone: it is already registered.
    const cashierOnPhone = await signIn(cashier);

    await cashierOnPhone.get("/sync/pull").expect(200);
    await ownerOnPhone.get("/sync/pull").expect(200);
  });

  it("stops a member who was suspended or removed, though the phone is still registered", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    await device(register(cashier, shop.branchId));
    const standing = (status: string) =>
      shop.owner.as
        .put(`${shop.path}/staff/${cashier.membershipId}/standing`, { status })
        .expect(204);

    await standing("SUSPENDED");
    expect(code(await pull(cashier).expect(403))).toBe("FORBIDDEN");
    await standing("ACTIVE");
    await pull(cashier).expect(200);
    await standing("REMOVED");
    expect(code(await pull(cashier).expect(403))).toBe("FORBIDDEN");
  });

  it("gives a phone the PIN checks of people at or below whoever is signed in on it, and nobody above", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    const keeper = await shop.join("STOCK_KEEPER");
    const pins = ["482915", "719203", "305718", "860427"];
    const people = [shop.owner, manager, cashier, keeper];
    for (const [index, who] of people.entries()) {
      await who.as.put(`${shop.path}/pin`, { pin: pins[index] }).expect(204);
      await device(register(who, shop.branchId));
    }
    const staffOn = async (who: TestMember) =>
      (
        (await pull(who).expect(200)).body as { staff: { role: string }[] }
      ).staff
        .map((member) => member.role)
        .sort();

    expect(await staffOn(shop.owner)).toEqual([
      "CASHIER",
      "MANAGER",
      "OWNER",
      "STOCK_KEEPER",
    ]);
    expect(await staffOn(manager)).toEqual([
      "CASHIER",
      "MANAGER",
      "STOCK_KEEPER",
    ]);
    expect(await staffOn(cashier)).toEqual(["CASHIER", "STOCK_KEEPER"]);
    expect(await staffOn(keeper)).toEqual(["CASHIER", "STOCK_KEEPER"]);
  });

  it("refuses a signed-in person whose phone was never registered, and anyone not signed in", async () => {
    const shop = await shopWithOwner(app);

    expect(code(await pull(shop.owner).expect(403))).toBe("DEVICE_REVOKED");
    await caller(app).get("/sync/pull").expect(401);
    await caller(app, { Authorization: "Bearer nonsense" })
      .get("/sync/pull")
      .expect(401);
  });
});

describe("branches", () => {
  it("are made, listed and renamed by the Owner only", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const input = { location: "Kaneshie Market", name: "Kaneshie" };

    const created = await shop.owner.as
      .post(`${shop.path}/branches`, {
        ...input,
        digitalAddress: "ga-183-8164",
      })
      .expect(201);

    const { id } = created.body as { id: string };
    expect(created.body).toMatchObject({
      digitalAddress: "GA-183-8164",
      status: "OPEN",
    });
    await shop.owner.as
      .put(`${shop.path}/branches/${id}`, { ...input, name: "Kaneshie 2" })
      .expect(200);
    const listed = (await manager.as.get(`${shop.path}/branches`).expect(200))
      .body as { branches: { name: string }[] };
    expect(listed.branches.map((branch) => branch.name)).toEqual([
      "Main shop",
      "Kaneshie 2",
    ]);
    // The spot it stands on: kept when a later change does not speak of it,
    // and gone when the owner removes it.
    const point = { latitude: 5.5658, longitude: -0.2358 };
    const pinned = await shop.owner.as
      .put(`${shop.path}/branches/${id}`, { ...input, point })
      .expect(200);
    expect(pinned.body).toMatchObject({ point });
    const kept = await shop.owner.as
      .put(`${shop.path}/branches/${id}`, { ...input, name: "Kaneshie 3" })
      .expect(200);
    expect(kept.body).toMatchObject({ name: "Kaneshie 3", point });
    const cleared = await shop.owner.as
      .put(`${shop.path}/branches/${id}`, { ...input, point: null })
      .expect(200);
    expect(cleared.body).toMatchObject({ point: null });
    await manager.as.post(`${shop.path}/branches`, input).expect(403);
    await manager.as.put(`${shop.path}/branches/${id}`, input).expect(403);
    await shop.owner.as
      .post(`${shop.path}/branches`, { name: "X" })
      .expect(400);
  });

  it("cannot be closed while holding stock or as the last one open, and lets its phones go", async () => {
    const shop = await shopWithOwner(app);
    const close = (id: string) =>
      shop.owner.as.post(`${shop.path}/branches/${id}/close`);

    const last = await close(shop.branchId).expect(409);
    expect(last.body).toMatchObject({
      code: "BRANCH_IN_USE",
      details: { lastOpenBranch: true },
    });

    const second = await branchOf(shop, "Second");
    const cashier = await shop.join("CASHIER");
    await register(cashier, second).expect(201);
    await close(second).expect(200);
    // Whoever sold there picks another branch, and carries on.
    expect(code(await pull(cashier).expect(403))).toBe("DEVICE_REVOKED");
    await register(cashier, shop.branchId).expect(201);
    await pull(cashier).expect(200);

    const third = await branchOf(shop, "Third");
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      const productId = randomUUID();
      const variantId = randomUUID();
      await tx.product.create({
        data: { businessId: shop.businessId, id: productId, name: "Milo" },
      });
      await tx.variant.create({
        data: {
          businessId: shop.businessId,
          id: variantId,
          productId,
        },
      });
      await tx.stockPosition.create({
        data: {
          branchId: third,
          businessId: shop.businessId,
          onHand: 1000n,
          variantId,
        },
      });
    });
    expect((await close(third).expect(409)).body).toMatchObject({
      details: { stockedItems: 1 },
    });

    const fourth = await branchOf(shop, "Fourth");
    const closed = await close(fourth).expect(200);
    expect(closed.body).toMatchObject({ status: "CLOSED" });
    // Closing it again is no error, and changes nothing.
    await close(fourth).expect(200);
  });

  it("are another business's to nobody", async () => {
    const shop = await shopWithOwner(app);
    const other = (await shopWithOwner(app)).owner;

    await other.as.get(`${shop.path}/branches`).expect(404);
    await other.as
      .put(`${shop.path}/branches/${shop.branchId}`, {
        location: "Taken",
        name: "Taken",
      })
      .expect(404);
    await other.as
      .post(`${other.path}/branches/${shop.branchId}/close`)
      .expect(404);
  });
});
