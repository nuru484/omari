import { newId } from "@omari/core";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { useSmsGateway } from "../../platform/sms";
import {
  GatewayError,
  type SmsGateway,
  type SmsMessage,
} from "../../platform/sms-gateway";
import { mountRoutes } from "../../routes";
import { queueSms, sendQueuedSms } from "./sms.usecase";

/*
 * A business's text messages (design 7.20, build plan 6.4): written first,
 * sent by the worker at most once, with the provider's delivery report
 * recorded against each.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = "sms-webhook-test-secret-0123456789";

afterEach(() => {
  useSmsGateway(undefined);
});
afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

/** A gateway that takes what it is given, or refuses the way it is told to. */
function fakeGateway(fail?: (message: SmsMessage) => Error | undefined) {
  const sent: SmsMessage[] = [];
  const gateway: SmsGateway = {
    name: "frog",
    send: (message) => {
      const refused = fail?.(message);
      if (refused) return Promise.reject(refused);
      sent.push(message);
      return Promise.resolve({
        provider: "frog",
        providerMessageId: `MSG_${newId()}`,
      });
    },
  };
  useSmsGateway(gateway);
  return sent;
}

const queue = (businessId: string, text: string, to = newPhone()) =>
  withTenant(businessId, (tx) =>
    queueSms(tx, { businessId, kind: "NOTICE", text, to }),
  );
const messageOf = (businessId: string, id: string) =>
  withTenant(businessId, (tx) =>
    tx.smsMessage.findFirstOrThrow({ where: { id } }),
  );
/**
 * Sends until this message has been taken: the queue is every business's,
 * and other tests' messages are in it too.
 */
async function sendUntil(businessId: string, id: string) {
  for (let round = 0; round < 50; round++) {
    await sendQueuedSms(100, new Date(), { businessId });
    const message = await messageOf(businessId, id);
    if (message.status !== "QUEUED" && message.status !== "SENDING")
      return message;
  }
  throw new Error("the message was never sent");
}

describe("a business's text message", () => {
  it("is written plain and counted, then sent once by the worker", async () => {
    const shop = await createDemoShop(opsDb);
    const sent = fakeGateway();
    const to = newPhone();
    const queued = await queue(
      shop.businessId,
      " Thank you \u2014 your receipt: GH\u20B545.00 ",
      to,
    );
    expect(queued.segments).toBe(1);
    expect(await messageOf(shop.businessId, queued.id)).toMatchObject({
      body: "Thank you - your receipt: GHS45.00",
      status: "QUEUED",
    });
    // Two workers at once: it is taken by one.
    await Promise.all([
      sendQueuedSms(100, new Date(), shop),
      sendQueuedSms(100, new Date(), shop),
    ]);
    const done = await sendUntil(shop.businessId, queued.id);
    expect(done).toMatchObject({ provider: "frog", status: "SENT" });
    expect(done.providerMessageId).toMatch(/^MSG_/);
    expect(sent.filter((message) => message.to === to)).toEqual([
      { body: "Thank you - your receipt: GHS45.00", to },
    ]);
    // Asked again, nothing is sent again.
    await sendQueuedSms(100, new Date(), shop);
    expect(sent.filter((message) => message.to === to)).toHaveLength(1);
  });

  it("refuses an empty message, and one longer than six texts, before it is written", async () => {
    const shop = await createDemoShop(opsDb);
    await expect(queue(shop.businessId, "   ")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await expect(queue(shop.businessId, "A".repeat(919))).rejects.toMatchObject(
      { code: "VALIDATION_FAILED" },
    );
    expect((await queue(shop.businessId, "A".repeat(918))).segments).toBe(6);
  });

  it("fails with the provider's reason, and is not tried again", async () => {
    const shop = await createDemoShop(opsDb);
    const to = newPhone();
    let asked = 0;
    fakeGateway((message) => {
      if (message.to !== to) return undefined;
      asked++;
      return new GatewayError(
        "frog",
        "PROVIDER_FAILED",
        "Frog did not accept the message (SENDER_ID_NOT_FOUND)",
      );
    });
    const queued = await queue(shop.businessId, "Hello", to);
    expect(await sendUntil(shop.businessId, queued.id)).toMatchObject({
      error: "Frog did not accept the message (SENDER_ID_NOT_FOUND)",
      status: "FAILED",
    });
    await sendQueuedSms(100, new Date(), shop);
    expect(asked).toBe(1);
  });

  it("gives up a send that was interrupted, without sending it again", async () => {
    const shop = await createDemoShop(opsDb);
    const to = newPhone();
    const sent = fakeGateway();
    const queued = await queue(shop.businessId, "Hello", to);
    // A worker took it eleven minutes ago and died before the answer.
    await opsDb.smsMessage.updateMany({
      data: {
        claimedAt: new Date(Date.now() - 11 * 60_000),
        status: "SENDING",
      },
      where: { id: queued.id },
    });
    await sendQueuedSms(100, new Date(), shop);
    expect(await messageOf(shop.businessId, queued.id)).toMatchObject({
      status: "FAILED",
    });
    expect(sent.filter((message) => message.to === to)).toEqual([]);
  });
});

describe("a provider's delivery report", () => {
  const report = (provider: string, body: object, secret = SECRET) =>
    request(app).post(`/v1/webhooks/sms/${provider}/${secret}`).send(body);

  it("marks the message delivered or failed, once, and ignores what it does not know", async () => {
    const shop = await createDemoShop(opsDb);
    fakeGateway();
    const [first, second] = [
      await queue(shop.businessId, "One"),
      await queue(shop.businessId, "Two"),
    ];
    const one = await sendUntil(shop.businessId, first.id);
    const two = await sendUntil(shop.businessId, second.id);

    // Still on its way: nothing changes.
    await report("frog", {
      msgid: one.providerMessageId,
      status: "WAITING",
    }).expect(200, { matched: 0 });
    await report("frog", {
      msgid: one.providerMessageId,
      status: "DELIVRD",
    }).expect(200, { matched: 1 });
    const delivered = await messageOf(shop.businessId, first.id);
    expect(delivered.status).toBe("DELIVERED");
    expect(delivered.deliveredAt).not.toBeNull();
    // A late report of failure does not undo a delivery.
    await report("frog", {
      msgid: one.providerMessageId,
      status: "EXPIRED",
    }).expect(200, { matched: 0 });
    expect((await messageOf(shop.businessId, first.id)).status).toBe(
      "DELIVERED",
    );

    await report("frog", {
      msgid: two.providerMessageId,
      reason: "Absent subscriber",
      status: "UNDELIV",
    }).expect(200, { matched: 1 });
    expect(await messageOf(shop.businessId, second.id)).toMatchObject({
      error: "UNDELIV Absent subscriber",
      status: "FAILED",
    });
    await report("frog", { msgid: "MSG_nobody", status: "DELIVRD" }).expect(
      200,
      { matched: 0 },
    );
    // Another provider's report for the same id is not this message's.
    await report("arkesel", {
      id: two.providerMessageId,
      status: "delivered",
    }).expect(200, { matched: 0 });
  });

  it("is taken only at the secret address", async () => {
    await report(
      "frog",
      { msgid: "x", status: "DELIVRD" },
      "wrong-secret",
    ).expect(404);
    await report("someone", { msgid: "x", status: "DELIVRD" }).expect(400);
  });
});

describe("one business's messages", () => {
  it("are not another's to read", async () => {
    const [mine, theirs] = [
      await createDemoShop(opsDb),
      await createDemoShop(opsDb),
    ];
    const queued = await queue(mine.businessId, "Hello");
    expect(
      await withTenant(theirs.businessId, (tx) =>
        tx.smsMessage.count({ where: { id: queued.id } }),
      ),
    ).toBe(0);
  });
});
