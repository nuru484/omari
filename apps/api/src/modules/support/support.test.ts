import type {
  MembershipView,
  SupportQueueRow,
  SupportRequestView,
} from "@omari/core";

import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { shopWithOwner, type TestMember } from "../../../test/shop";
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

const seen = async (who: TestMember) =>
  (
    (await who.as.get(`${who.path}/support`).expect(200)).body as {
      requests: SupportRequestView[];
    }
  ).requests;

describe("support", () => {
  it("takes what a member writes once, shows it to them and the owner, and brings back Omari's answer", async () => {
    const shop = await shopWithOwner(app);
    const [cashier, other] = [
      await shop.join("CASHIER"),
      await shop.join("CASHIER"),
    ];
    const asked = {
      id: newId(),
      message: " A customer paid and I cannot see it. ",
      topic: "PAYMENT",
    };
    await cashier.as.post(`${shop.path}/support`, asked).expect(204);
    await cashier.as.post(`${shop.path}/support`, asked).expect(204);
    await cashier.as
      .post(`${shop.path}/support`, { ...asked, id: newId(), message: "Hm" })
      .expect(400);

    expect(await seen(cashier)).toMatchObject([
      { message: asked.message.trim(), reply: null, topic: "PAYMENT" },
    ]);
    expect(await seen(shop.owner)).toHaveLength(1);
    expect(await seen(other)).toEqual([]);
    const stranger = (await shopWithOwner(app)).owner;
    await stranger.as.get(`${shop.path}/support`).expect(404);

    const admin = await signedInOperator(app);
    const reply = `/support/${shop.businessId}/${asked.id}/reply`;
    await admin.as.post(reply, { reply: "It has arrived now." }).expect(204);
    // Answered once.
    await admin.as.post(reply, { reply: "Something else." }).expect(409);
    expect((await seen(cashier))[0]?.reply).toBe("It has arrived now.");
    const { requests } = (await admin.as.get("/support?answered=1").expect(200))
      .body as { requests: SupportQueueRow[] };
    expect(requests.find((row) => row.id === asked.id)).toMatchObject({
      businessName: "Adwoa's Provisions",
      from: "cashier",
    });

    const outsider = await signedInOperator(
      app,
      await roleWith(["audit.read"]),
    );
    await outsider.as.get("/support").expect(403);
    await outsider.as.post(reply, { reply: "Not mine." }).expect(403);
  });
});

describe("the stock work shown in the app", () => {
  it("is the owner's to turn on, and reaches the phone at its next sync", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const path = `${shop.path}/app-settings`;
    await shop.owner.as
      .post(`${shop.path}/devices`, { branchId: shop.branchId, name: "Phone" })
      .expect(201);
    const onPhone = async () =>
      (
        (await shop.owner.as.get("/sync/pull").expect(200)).body as {
          settings: { stockTools: boolean };
        }
      ).settings.stockTools;

    expect((await shop.owner.as.get(path).expect(200)).body).toEqual({
      madeToOrder: false,
      stockTools: false,
    });
    expect(await onPhone()).toBe(false);
    await manager.as.put(path, { stockTools: true }).expect(403);
    await shop.owner.as.put(path, { stockTools: true }).expect(204);
    expect(await onPhone()).toBe(true);
  });

  it("shows recipes only to a business that says it makes things to order", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const path = `${shop.path}/app-settings`;
    const shown = async () =>
      (
        (await manager.as.get("/me/businesses").expect(200)).body as {
          businesses: MembershipView[];
        }
      ).businesses[0]?.madeToOrder;
    expect(await shown()).toBe(false);
    await manager.as.put(path, { madeToOrder: true }).expect(403);
    await shop.owner.as.put(path, { madeToOrder: true }).expect(204);
    expect(await shown()).toBe(true);
    // The other switch was not touched.
    expect((await shop.owner.as.get(path).expect(200)).body).toEqual({
      madeToOrder: true,
      stockTools: false,
    });
  });
});
