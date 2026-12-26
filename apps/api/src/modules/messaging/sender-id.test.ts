import { newId, type SenderIdQueueRow, type SenderIdView } from "@omari/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { queueSms } from "./sms.usecase";

/*
 * The name a business's messages come from (design 7.20, build plan 6.4):
 * Omari's shared name until a person at Omari approves the business's own.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

// The queue shows the fifty requests that have waited longest, and this
// database is never emptied: requests earlier runs left waiting are set
// aside, or one day they fill the queue and a new request is never seen.
beforeAll(async () => {
  await opsDb.senderId.updateMany({
    data: {
      decidedAt: new Date(),
      reason: "Left waiting by an earlier test run",
      status: "REJECTED",
    },
    where: {
      requestedAt: { lt: new Date(Date.now() - 10 * 60_000) },
      status: "REQUESTED",
    },
  });
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const view = async (shop: TestShop) =>
  (await shop.owner.as.get(`${shop.path}/sender-id`).expect(200))
    .body as SenderIdView;
const ask = (shop: TestShop, name: string) =>
  shop.owner.as.post(`${shop.path}/sender-id`, { name });
/** The sender a message queued now would carry. */
const senderOfNext = async (shop: TestShop) => {
  const { id } = await withTenant(shop.businessId, (tx) =>
    queueSms(tx, {
      businessId: shop.businessId,
      kind: "NOTICE",
      text: "Hello",
      to: newPhone(),
    }),
  );
  const message = await withTenant(shop.businessId, (tx) =>
    tx.smsMessage.findFirstOrThrow({ where: { id } }),
  );
  // Left as it is: the worker of another test file may send it, which harms nothing.
  return message.senderId;
};

describe("a business's own sender name", () => {
  it("is asked for by the business, approved at Omari, and then carried by its messages", async () => {
    const shop = await shopWithOwner(app);
    expect(await view(shop)).toEqual({
      fee: "0",
      inUse: null,
      request: null,
      shared: "Omari",
      unpaid: null,
    });
    expect(await senderOfNext(shop)).toBeNull();

    const asked = (await ask(shop, "  Adwoa   Shop ").expect(201))
      .body as SenderIdView;
    expect(asked.request).toMatchObject({
      name: "Adwoa Shop",
      status: "REQUESTED",
    });
    // One request waits at a time, and it is not in use yet.
    expect((await ask(shop, "Adwoa Two")).status).toBe(409);
    expect(await senderOfNext(shop)).toBeNull();

    const operator = await signedInOperator(app);
    const queue = (await operator.as.get("/sender-ids").expect(200)).body as {
      queue: SenderIdQueueRow[];
    };
    const mine = queue.queue.find((row) => row.businessId === shop.businessId);
    expect(mine).toMatchObject({ inUse: null, name: "Adwoa Shop" });
    const decide = (id: string, body: object) =>
      operator.as.post(`/sender-ids/${shop.businessId}/${id}/decision`, body);
    await decide(mine?.id ?? "", { approve: true }).expect(204);
    // Decided once.
    expect((await decide(mine?.id ?? "", { approve: true })).status).toBe(409);

    expect(await view(shop)).toMatchObject({
      inUse: "Adwoa Shop",
      request: null,
    });
    expect(await senderOfNext(shop)).toBe("Adwoa Shop");
    const audits = await opsDb.auditEvent.findMany({
      where: { resourceId: mine?.id ?? "" },
    });
    expect(audits.map((one) => one.action).sort()).toEqual([
      "sender_id.approved",
      "sender_id.requested",
    ]);

    // A second name: refused with a reason, the first stays in use.
    await ask(shop, "ADWOA").expect(201);
    const second = (
      (await operator.as.get("/sender-ids").expect(200)).body as {
        queue: SenderIdQueueRow[];
      }
    ).queue.find((row) => row.businessId === shop.businessId);
    expect(second).toMatchObject({ inUse: "Adwoa Shop", name: "ADWOA" });
    expect((await decide(second?.id ?? "", { approve: false })).status).toBe(
      400,
    );
    await decide(second?.id ?? "", {
      approve: false,
      reason: "The networks hold that name for another company",
    }).expect(204);
    expect(await view(shop)).toMatchObject({
      inUse: "Adwoa Shop",
      request: {
        name: "ADWOA",
        reason: "The networks hold that name for another company",
        status: "REJECTED",
      },
    });
    // A third, approved, takes the first one's place.
    await ask(shop, "Adwoa GH").expect(201);
    const third = (
      (await operator.as.get("/sender-ids").expect(200)).body as {
        queue: SenderIdQueueRow[];
      }
    ).queue.find((row) => row.businessId === shop.businessId);
    await decide(third?.id ?? "", { approve: true }).expect(204);
    expect(await view(shop)).toMatchObject({
      inUse: "Adwoa GH",
      request: null,
    });
    expect(await senderOfNext(shop)).toBe("Adwoa GH");
  });

  it("takes only a name the networks would, from who runs messages, for their own business", async () => {
    const shop = await shopWithOwner(app);
    for (const name of [
      "ab",
      "A name that is too long",
      "0241234567",
      "Adwoa!",
    ])
      expect((await ask(shop, name)).status).toBe(400);
    const cashier = await shop.join("CASHIER");
    expect(
      (await cashier.as.post(`${shop.path}/sender-id`, { name: "Adwoa" }))
        .status,
    ).toBe(403);
    expect((await cashier.as.get(`${shop.path}/sender-id`)).status).toBe(403);
    const other = await shopWithOwner(app);
    expect(
      (await other.owner.as.post(`${shop.path}/sender-id`, { name: "Adwoa" }))
        .status,
    ).toBe(404);
  });

  it("is decided only by an operator who may", async () => {
    const shop = await shopWithOwner(app);
    await ask(shop, "Adwoa").expect(201);
    const reader = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    expect((await reader.as.get("/sender-ids")).status).toBe(403);
    expect(
      (
        await reader.as.post(
          `/sender-ids/${shop.businessId}/${newId()}/decision`,
          { approve: true },
        )
      ).status,
    ).toBe(403);
  });
});
