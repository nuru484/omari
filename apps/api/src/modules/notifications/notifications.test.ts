import { newId, type NotificationPage } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { roleWith, signedInOperator } from "../../../test/console";
import { shopWithOwner, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { NOTIFY_EVENTS, notifyFromEvent, sweepNotifications } from "./notify";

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

/** Hands the business's events to the notifier, as the worker does. */
async function settle(businessId: string) {
  for (const event of await opsDb.outboxEvent.findMany({
    where: { businessId, type: { in: NOTIFY_EVENTS } },
  }))
    await notifyFromEvent({ ...event, eventId: event.id });
}
const seen = async (who: TestMember) =>
  (await who.as.get(`${who.path}/notifications`).expect(200))
    .body as NotificationPage;

describe("notifications", () => {
  it("reach whoever they concern, once, and stay unread until each person reads them", async () => {
    const shop = await shopWithOwner(app);
    const [cashier, other] = [
      await shop.join("CASHIER"),
      await shop.join("CASHIER"),
    ];
    const id = newId();
    await cashier.as
      .post(`${shop.path}/support`, {
        id,
        message: "A customer paid and I cannot see it.",
        topic: "PAYMENT",
      })
      .expect(204);
    await settle(shop.businessId);
    const admin = await signedInOperator(app);
    const asked = async (who: typeof admin) =>
      (
        (await who.as.get("/notifications").expect(200))
          .body as NotificationPage
      ).notifications.filter((one) => one.kind === "support.asked");
    expect((await asked(admin))[0]).toMatchObject({
      link: "/console/support",
      read: false,
    });
    // An operator whose role does not answer support is not told.
    const auditor = await signedInOperator(app, await roleWith(["audit.read"]));
    expect(await asked(auditor)).toEqual([]);

    await admin.as
      .post(`/support/${shop.businessId}/${id}/reply`, { reply: "Seen now." })
      .expect(204);
    await settle(shop.businessId);
    await settle(shop.businessId);

    const mine = await seen(cashier);
    expect(mine).toMatchObject({
      next: null,
      notifications: [{ kind: "support.answered", link: "help", read: false }],
      unread: 1,
    });
    // Only whoever asked is told of the answer.
    expect((await seen(other)).notifications).toEqual([]);
    // Staff joining is the owner's to know, and not a cashier's.
    const member = await opsDb.membership.findFirstOrThrow({
      where: { businessId: shop.businessId, role: "CASHIER" },
    });
    await notifyFromEvent({
      aggregateId: member.id,
      businessId: shop.businessId,
      eventId: newId(),
      payload: {},
      type: "staff.joined",
    });
    expect((await seen(shop.owner)).notifications.map((n) => n.kind)).toEqual([
      "staff.joined",
    ]);
    expect((await seen(other)).unread).toBe(0);

    // One that is not theirs to read cannot be marked by naming it.
    await other.as
      .post(`${shop.path}/notifications/read`, {
        ids: [mine.notifications[0]?.id],
      })
      .expect(204);
    expect((await seen(cashier)).unread).toBe(1);
    await cashier.as.post(`${shop.path}/notifications/read`, {}).expect(204);
    expect(await seen(cashier)).toMatchObject({
      notifications: [{ read: true }],
      unread: 0,
    });
    const stranger = (await shopWithOwner(app)).owner;
    await stranger.as.get(`${shop.path}/notifications`).expect(404);
  });

  it("ask for nothing once their time is up, stay to look back at, and are swept away long after", async () => {
    const shop = await shopWithOwner(app);
    await notifyFromEvent({
      aggregateId: shop.businessId,
      businessId: shop.businessId,
      eventId: newId(),
      payload: {},
      type: "business.approved",
    });
    expect((await seen(shop.owner)).unread).toBe(1);
    const ended = (daysAgo: number) =>
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
        await tx.$executeRaw`UPDATE notification SET expires_at = now() - make_interval(days => ${daysAgo}::int) WHERE business_id = ${shop.businessId}::uuid`;
      });
    await ended(1);
    await sweepNotifications();
    expect(await seen(shop.owner)).toMatchObject({
      notifications: [{ read: true }],
      unread: 0,
    });
    await ended(91);
    await sweepNotifications();
    expect(await seen(shop.owner)).toMatchObject({ notifications: [] });
  });
});
