import {
  type BulkReminderPreview,
  newId,
  type ReminderPreview,
  type RemindersSent,
} from "@omari/core";
import { randomInt } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { addCredits, sendQueuedSms } from "../messaging";

/*
 * Reminders of what is owed (design 7.17, build plan 6.2): a text the
 * shop chooses to send, to one customer or to everyone who owes, for a
 * credit each, carrying the link to pay where the shop takes mobile
 * money. A customer is reminded at most once a day.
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

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });

/** A customer of the shop who owes it `owes` pesewas. */
async function debtor(
  shop: { businessId: string },
  owes: bigint,
  dueOn: null | string = null,
) {
  const id = newId();
  const phone = `+23320${String(randomInt(10_000_000)).padStart(7, "0")}`;
  await withTenant(shop.businessId, async (tx) => {
    await tx.customer.create({
      data: {
        balance: owes,
        businessId: shop.businessId,
        creditDueOn: dueOn ? new Date(dueOn) : null,
        id,
        name: "Kwame Mensah",
        phone,
      },
    });
    if (owes > 0n)
      await tx.creditEntry.create({
        data: {
          amount: owes,
          businessId: shop.businessId,
          customerId: id,
          id: newId(),
          occurredAt: new Date(),
          type: "CHARGE",
        },
      });
  });
  return { id, phone };
}
const give = (shop: { businessId: string }, credits: number) =>
  withTenant(shop.businessId, (tx) =>
    addCredits(tx, "GRANT", {
      businessId: shop.businessId,
      credits: BigInt(credits),
    }),
  );
const kept = (shop: { businessId: string }) =>
  withTenant(shop.businessId, async (tx) => ({
    credits:
      (
        await tx.smsCreditAccount.findUnique({
          where: { businessId: shop.businessId },
        })
      )?.balance ?? 0n,
    links: await tx.creditRepayment.findMany({
      where: { businessId: shop.businessId },
    }),
    texts: await tx.smsMessage.findMany({
      orderBy: { id: "asc" },
      where: { businessId: shop.businessId, kind: "REMINDER" },
    }),
  }));
/** Changes a shop's messages as the database's owner: what no role of the app may do. */
const rewrite = (
  shop: { businessId: string },
  change: { createdBack?: string; notBefore?: Date },
) =>
  ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
    if (change.createdBack)
      await tx.$executeRaw`UPDATE sms_message SET created_at = created_at - ${change.createdBack}::interval`;
    if (change.notBefore)
      await tx.$executeRaw`UPDATE sms_message SET not_before = ${change.notBefore}`;
  });
const one = (shop: { businessId: string }, customerId: string) =>
  `/businesses/${shop.businessId}/customers/${customerId}/reminder`;
const all = (shop: { businessId: string }) =>
  `/businesses/${shop.businessId}/credit-reminders`;
const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

describe("a reminder to one customer", () => {
  it("texts what they owe with the link to pay, for a credit, once a day", async () => {
    const shop = await createDemoShop(opsDb, { name: "Adwoa's Provisions" });
    const owner = ownerOf(shop);
    const kwame = await debtor(shop, 15_000n, "2026-11-05");

    const before = (await owner.get(one(shop, kwame.id)).expect(200))
      .body as ReminderPreview;
    expect(before).toMatchObject({
      available: "0",
      credits: 1,
      remindedAt: null,
    });
    expect(before.text).toMatch(
      // The link is made on sending: until then it reads as three dots.
      /^Reminder from Adwoa's Provisions: you owe GHS 150\.00, due 5 Nov\. Pay: https?:\/\/\S+\/pay\/\.\.\.$/,
    );
    // Looking makes no link and sends nothing.
    expect(await kept(shop)).toMatchObject({ links: [], texts: [] });

    // Without a credit nothing is sent, and no link is left behind.
    expect(code(await owner.post(one(shop, kwame.id)).expect(402))).toBe(
      "INSUFFICIENT_SMS_CREDITS",
    );
    expect(await kept(shop)).toMatchObject({ links: [], texts: [] });

    await give(shop, 3);
    const sent = (await owner.post(one(shop, kwame.id)).expect(201))
      .body as RemindersSent;
    expect(sent).toMatchObject({ reminded: 0, sent: 1 });
    const after = await kept(shop);
    expect(after.credits).toBe(2n);
    expect(after.links).toHaveLength(1);
    expect(after.links[0]).toMatchObject({ amount: 15_000n, status: "OPEN" });
    expect(after.texts).toHaveLength(1);
    expect(after.texts[0]).toMatchObject({
      customerId: kwame.id,
      segments: 1,
      to: kwame.phone,
    });
    expect(after.texts[0]?.body).toMatch(
      new RegExp(
        `^Reminder from Adwoa's Provisions: you owe GHS 150\\.00, due 5 Nov\\. Pay: https?://\\S+/pay/${after.links[0]?.payToken ?? "!"}$`,
      ),
    );

    // The same day again is refused, and says when they were reminded.
    expect(code(await owner.post(one(shop, kwame.id)).expect(409))).toBe(
      "ALREADY_REMINDED",
    );
    expect(
      (
        (await owner.get(one(shop, kwame.id)).expect(200))
          .body as ReminderPreview
      ).remindedAt,
    ).not.toBeNull();
    expect((await kept(shop)).texts).toHaveLength(1);

    // A day later the link in use is carried again: no second link.
    await rewrite(shop, { createdBack: "25 hours" });
    await owner.post(one(shop, kwame.id)).expect(201);
    const later = await kept(shop);
    expect(later.links).toHaveLength(1);
    expect(later.texts).toHaveLength(2);
    expect(later.texts[1]?.body).toBe(later.texts[0]?.body);

    const audit = await opsDb.auditEvent.findMany({
      where: { action: "credit.reminder_sent", businessId: shop.businessId },
    });
    expect(audit).toHaveLength(2);
  });

  it("asks them to pay at the shop where it has no wallet, and is not for one who owes nothing", async () => {
    const shop = await shopWithOwner(app);
    await give(shop, 5);
    const kwame = await debtor(shop, 950n);
    const at = `${shop.path}/customers/${kwame.id}/reminder`;
    expect(
      ((await shop.owner.as.get(at).expect(200)).body as ReminderPreview).text,
    ).toMatch(/: you owe GHS 9\.50\. Please pay at the shop\.$/);
    await shop.owner.as.post(at).expect(201);
    expect((await kept(shop)).links).toEqual([]);

    const clear = await debtor(shop, 0n);
    await shop.owner.as
      .post(`${shop.path}/customers/${clear.id}/reminder`)
      .expect(409);
    await shop.owner.as
      .post(`${shop.path}/customers/${newId()}/reminder`)
      .expect(404);
    expect((await kept(shop)).texts).toHaveLength(1);
  });

  it("is for whoever may collect credit, in their own business", async () => {
    const shop = await shopWithOwner(app);
    await give(shop, 5);
    const kwame = await debtor(shop, 950n);
    const at = `${shop.path}/customers/${kwame.id}/reminder`;
    const keeper = await shop.join("STOCK_KEEPER");
    await keeper.as.get(at).expect(403);
    await keeper.as.post(at).expect(403);
    await keeper.as.post(`${shop.path}/credit-reminders`).expect(403);
    const other = await shopWithOwner(app);
    await other.owner.as.get(at).expect(404);
    await other.owner.as.post(at).expect(404);
    const cashier = await shop.join("CASHIER");
    await cashier.as.post(at).expect(201);
    expect((await kept(shop)).texts).toHaveLength(1);
    expect((await kept(other)).texts).toEqual([]);
  });

  it("written at night waits for 8 in the morning", async () => {
    const shop = await shopWithOwner(app);
    await give(shop, 5);
    const kwame = await debtor(shop, 950n);
    const sent = (
      await shop.owner.as
        .post(`${shop.path}/customers/${kwame.id}/reminder`)
        .expect(201)
    ).body as RemindersSent;
    const [text] = (await kept(shop)).texts;
    const hour = new Date().getUTCHours();
    if (hour >= 8 && hour < 20) expect(text?.notBefore).toBeNull();
    else {
      expect(text?.notBefore?.toISOString()).toBe(sent.sendsAt);
      expect(text?.notBefore?.getUTCHours()).toBe(8);
    }
    // Whatever the hour of this run: a message held for later is not sent before its time.
    const morning = new Date(Date.now() + 36 * 3_600_000);
    await rewrite(shop, { notBefore: morning });
    for (let round = 0; round < 40; round++)
      if ((await sendQueuedSms(100, new Date(), shop)).sent === 0) break;
    expect((await kept(shop)).texts[0]?.status).toBe("QUEUED");
    for (let round = 0; round < 40; round++) {
      await sendQueuedSms(100, new Date(morning.getTime() + 1000), shop);
      if ((await kept(shop)).texts[0]?.status !== "QUEUED") break;
    }
    expect((await kept(shop)).texts[0]?.status).toBe("SENT");
  });
});

describe("reminding everyone who owes", () => {
  it("texts each once, leaves out who was reminded today, and sends nothing without the credits", async () => {
    const shop = await createDemoShop(opsDb);
    const owner = ownerOf(shop);
    const [first, second, third] = [
      await debtor(shop, 5_000n),
      await debtor(shop, 12_000n),
      await debtor(shop, 800n),
    ];
    await debtor(shop, 0n);
    await give(shop, 1);
    await owner.post(one(shop, first.id)).expect(201);

    expect((await owner.get(all(shop)).expect(200)).body).toMatchObject({
      available: "0",
      credits: "2",
      customers: 2,
      more: false,
      reminded: 1,
      short: "2",
    } satisfies Partial<BulkReminderPreview>);
    expect(code(await owner.post(all(shop)).expect(402))).toBe(
      "INSUFFICIENT_SMS_CREDITS",
    );
    expect(await kept(shop)).toMatchObject({ credits: 0n });
    expect((await kept(shop)).texts).toHaveLength(1);
    expect((await kept(shop)).links).toHaveLength(1);

    await give(shop, 10);
    expect((await owner.post(all(shop)).expect(201)).body).toMatchObject({
      reminded: 1,
      sent: 2,
    });
    const after = await kept(shop);
    expect(after.credits).toBe(8n);
    expect(after.texts.map((text) => text.to).sort()).toEqual(
      [first.phone, second.phone, third.phone].sort(),
    );
    expect(after.links).toHaveLength(3);
    // Pressed again, there is nobody left to remind today.
    expect((await owner.post(all(shop)).expect(201)).body).toMatchObject({
      reminded: 3,
      sent: 0,
    });
    expect((await kept(shop)).texts).toHaveLength(3);
  });
});
