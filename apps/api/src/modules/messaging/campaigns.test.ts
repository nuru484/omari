import {
  type CampaignPreview,
  type CampaignRow,
  type CampaignView,
  newId,
  type SaleRecord2Wire,
} from "@omari/core";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { useSmsGateway } from "../../platform/sms";
import { GatewayError, type SmsGateway } from "../../platform/sms-gateway";
import { mountRoutes } from "../../routes";
import { sendBatch, sendCampaigns } from "./campaigns.usecase";
import { addCredits } from "./credits.usecase";
import { sendQueuedSms } from "./sms.usecase";

const limits = vi.hoisted(() => ({ daily: 10_000, recipients: 5_000 }));
vi.mock("../../platform/settings", async (original) => {
  const actual = await original<typeof import("../../platform/settings")>();
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      key === "sms.campaign_recipients"
        ? Promise.resolve(limits.recipients)
        : key === "sms.campaign_daily"
          ? Promise.resolve(limits.daily)
          : actual.setting(key),
  };
});

/*
 * Messages to many customers (design 7.20, build plan 6.7, scenario S18):
 * only customers who agree, of the campaign's own business, each once;
 * credits set aside at the start, used a message at a time and the rest
 * freed; consent checked again at each customer's turn (INV-10).
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterEach(() => {
  useSmsGateway(undefined);
  limits.recipients = 5_000;
  limits.daily = 10_000;
});
afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

// Ten in the morning and ten at night, Ghana time, after this moment.
const DAY = new Date();
DAY.setUTCDate(DAY.getUTCDate() + 1);
DAY.setUTCHours(10, 0, 0, 0);
const NIGHT = new Date(DAY.getTime() + 12 * 3_600_000);

const asOwner = (shop: DemoShop) => {
  const call = (method: "get" | "post", path: string) =>
    request(app)
      [method](`/v1/businesses/${shop.businessId}${path}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`);
  return {
    get: (path: string) => call("get", path),
    post: (path: string, body?: object) => call("post", path).send(body),
  };
};

type Consent = "GRANTED" | "NONE" | "WITHDRAWN";
/** So many customers of a shop, standing as given on messages. */
async function people(
  shop: { businessId: string },
  count: number,
  consent: Consent = "GRANTED",
  name = "Abena",
) {
  const rows = Array.from({ length: count }, (_, i) => ({
    businessId: shop.businessId,
    consent,
    id: newId(),
    name: `${name} ${String(i + 1)}`,
    phone: newPhone(),
  }));
  await withTenant(shop.businessId, (tx) =>
    tx.customer.createMany({ data: rows }),
  );
  return rows;
}
const give = (shop: { businessId: string }, credits: number) =>
  withTenant(shop.businessId, (tx) =>
    addCredits(tx, "GRANT", {
      businessId: shop.businessId,
      credits: BigInt(credits),
    }),
  );
const account = (shop: { businessId: string }) =>
  withTenant(shop.businessId, (tx) =>
    tx.smsCreditAccount.findUniqueOrThrow({
      where: { businessId: shop.businessId },
    }),
  );
const entries = async (shop: { businessId: string }) => {
  const rows = await withTenant(shop.businessId, (tx) =>
    tx.smsCreditEntry.groupBy({
      _sum: { credits: true },
      by: ["type"],
      where: { businessId: shop.businessId },
    }),
  );
  return Object.fromEntries(
    rows.map((row) => [row.type, Number(row._sum.credits ?? 0n)]),
  );
};
const texts = (shop: { businessId: string }) =>
  withTenant(shop.businessId, (tx) =>
    tx.smsMessage.findMany({
      where: { businessId: shop.businessId, kind: "CAMPAIGN" },
    }),
  );
const everyone = { kind: "ALL" } as const;
const TEXT = "Hello {name}, new stock at {business} today.";
const start = (shop: DemoShop, change: object = {}) =>
  asOwner(shop).post("/campaigns", {
    audience: everyone,
    id: newId(),
    sendAt: null,
    text: TEXT,
    ...change,
  });
const started = async (shop: DemoShop, change: object = {}) =>
  (await start(shop, change).expect(201)).body as CampaignView;
const read = async (shop: DemoShop, id: string) =>
  (await asOwner(shop).get(`/campaigns/${id}`).expect(200))
    .body as CampaignView;
const preview = async (shop: DemoShop, change: object = {}) =>
  (
    await asOwner(shop)
      .post("/campaigns/preview", { audience: everyone, text: TEXT, ...change })
      .expect(200)
  ).body as CampaignPreview;
const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

describe("a message to customers, before it is sent", () => {
  it("counts only customers who agree, and says what it costs and what is short", async () => {
    const shop = await createDemoShop(opsDb, { name: "Adwoa's Provisions" });
    const [first] = await people(shop, 3);
    await people(shop, 2, "NONE");
    await people(shop, 2, "WITHDRAWN");
    const [gone] = await people(shop, 1);
    await withTenant(shop.businessId, (tx) =>
      tx.customer.update({
        data: { anonymisedAt: new Date(), phone: `gone-${newId().slice(-11)}` },
        where: {
          businessId_id: { businessId: shop.businessId, id: gone?.id ?? "" },
        },
      }),
    );

    const none = await preview(shop);
    expect(none).toMatchObject({
      available: "0",
      credits: "3",
      overLimit: false,
      parts: 1,
      paused: null,
      recipients: 3,
      sender: "Omari",
      short: "3",
    });
    expect(none.example).toMatch(
      /^Hello Abena \d, new stock at Adwoa's Provisions today\. Stop: https?:\/\/\S+\/stop\/\S{22}$/,
    );
    expect(first).toBeDefined();
    await give(shop, 10);
    expect(await preview(shop)).toMatchObject({ available: "10", short: "0" });
    // A long message is more parts, and so more credits, a customer.
    expect(
      await preview(shop, { text: `${"Long news. ".repeat(20)}{name}` }),
    ).toMatchObject({ credits: "6", parts: 2, recipients: 3 });

    // Nothing was written by looking.
    expect(
      (
        (await asOwner(shop).get("/campaigns").expect(200)).body as {
          campaigns: CampaignRow[];
        }
      ).campaigns,
    ).toEqual([]);
    expect((await account(shop)).held).toBe(0n);
  });

  it("is refused with nobody to send to, without the credits, or when it is not a message", async () => {
    const shop = await createDemoShop(opsDb);
    await people(shop, 2, "NONE");
    expect(code(await start(shop).expect(409))).toBe("NO_RECIPIENTS");
    await people(shop, 4);
    await give(shop, 3);
    expect(code(await start(shop).expect(402))).toBe(
      "INSUFFICIENT_SMS_CREDITS",
    );
    expect((await account(shop)).held).toBe(0n);
    await start(shop, { text: " " }).expect(400);
    await start(shop, { audience: { kind: "NOBODY" } }).expect(400);
    // A time already gone, and a time in the night, are refused.
    await start(shop, {
      sendAt: new Date(Date.now() - 3_600_000).toISOString(),
    }).expect(400);
    await start(shop, { sendAt: NIGHT.toISOString() }).expect(400);
    expect(await texts(shop)).toEqual([]);
  });

  it("is limited in how many people it may reach at once and in a day", async () => {
    const shop = await createDemoShop(opsDb);
    await people(shop, 4);
    await give(shop, 100);
    limits.recipients = 3;
    expect((await preview(shop)).overLimit).toBe(true);
    expect(code(await start(shop).expect(409))).toBe("CAMPAIGN_LIMIT");
    limits.recipients = 5_000;
    limits.daily = 7;
    await started(shop);
    expect((await preview(shop)).overLimit).toBe(true);
    expect(code(await start(shop).expect(409))).toBe("CAMPAIGN_LIMIT");
    expect((await account(shop)).held).toBe(4n);
  });
});

describe("a message being sent (S18)", () => {
  it("reaches each customer once, skips who withdrew before their turn, survives a crash, and frees what it did not use", async () => {
    const shop = await createDemoShop(opsDb);
    const customers = await people(shop, 200);
    await give(shop, 200);
    const id = newId();
    const made = await started(shop, { id });
    expect(made).toMatchObject({
      credits: { held: "200", used: "0" },
      recipients: 200,
      status: "SENDING",
    });
    // Pressed twice, it is one message and one amount set aside.
    expect((await start(shop, { id }).expect(201)).body).toMatchObject({ id });
    expect(await account(shop)).toMatchObject({ balance: 200n, held: 200n });

    // In the night nothing goes.
    expect(await sendCampaigns(NIGHT, 149, shop)).toMatchObject({ sent: 0 });
    expect(await sendCampaigns(DAY, 149, shop)).toMatchObject({ sent: 149 });

    // The next in line stops messages by their link before their turn.
    const next = await withTenant(shop.businessId, (tx) =>
      tx.campaignRecipient.findFirstOrThrow({
        include: { customer: { select: { phone: true, stopToken: true } } },
        orderBy: { id: "asc" },
        where: { campaignId: id, status: "QUEUED" },
      }),
    );
    await request(app)
      .post(`/v1/stop/${next.customer.stopToken ?? ""}`)
      .send({ action: "STOP" })
      .expect(200);

    // A worker that dies part way through a batch leaves nothing half done.
    await expect(
      withTenant(shop.businessId, async (tx) => {
        await sendBatch(tx, shop.businessId, id, DAY, 30);
        throw new Error("the worker died");
      }),
    ).rejects.toThrow("the worker died");
    expect(await texts(shop)).toHaveLength(149);

    // Two workers at once do not send anyone twice.
    const runs = await Promise.all([
      sendCampaigns(DAY, 30, shop),
      sendCampaigns(DAY, 30, shop),
    ]);
    expect(runs[0].sent + runs[1].sent).toBeGreaterThan(0);
    while ((await sendCampaigns(DAY, 50, shop)).sent > 0);

    const sent = await texts(shop);
    expect(sent).toHaveLength(199);
    expect(new Set(sent.map((sms) => sms.to)).size).toBe(199);
    expect(sent.some((sms) => sms.to === next.customer.phone)).toBe(false);
    expect(sent.every((sms) => sms.body.includes("/stop/"))).toBe(true);
    expect(customers).toHaveLength(200);

    const done = await read(shop, id);
    expect(done).toMatchObject({
      credits: { held: "200", used: "199" },
      results: {
        optOuts: 1,
        skipped: { cancelled: 0, consent: 1, gone: 0 },
        waiting: 0,
      },
      sent: 199,
      status: "DONE",
    });
    expect(done.finishedAt).not.toBeNull();
    expect(await account(shop)).toMatchObject({ balance: 1n, held: 0n });
    expect(await entries(shop)).toEqual({
      CONSUME: 199,
      GRANT: 200,
      HOLD: 200,
      RELEASE: 1,
    });
    // Sending again changes nothing.
    expect(await sendCampaigns(DAY, 50, shop)).toMatchObject({ sent: 0 });
    expect(await account(shop)).toMatchObject({ balance: 1n, held: 0n });
  });

  it("waits for its time, can be paused and carried on, and cancelled with the rest freed", async () => {
    const shop = await createDemoShop(opsDb);
    await people(shop, 6);
    await give(shop, 20);
    const later = new Date(DAY.getTime() + 3_600_000);
    const made = await started(shop, { sendAt: later.toISOString() });
    expect(made.status).toBe("SCHEDULED");
    expect(await sendCampaigns(DAY, 2, shop)).toMatchObject({ sent: 0 });
    const after = new Date(later.getTime() + 60_000);
    expect(await sendCampaigns(after, 2, shop)).toMatchObject({ sent: 2 });
    const at = `/campaigns/${made.id}`;

    expect(
      (await asOwner(shop).post(`${at}/pause`).expect(200)).body,
    ).toMatchObject({ pausedFor: "OWNER", status: "PAUSED" });
    expect(await sendCampaigns(after, 2, shop)).toMatchObject({ sent: 0 });
    expect(
      (await asOwner(shop).post(`${at}/resume`).expect(200)).body,
      // Its time is still to come by the clock on the wall, so it waits again.
    ).toMatchObject({ pausedFor: null, status: "SCHEDULED" });
    expect(await sendCampaigns(after, 2, shop)).toMatchObject({ sent: 2 });

    const cancelled = (await asOwner(shop).post(`${at}/cancel`).expect(200))
      .body as CampaignView;
    expect(cancelled).toMatchObject({
      credits: { held: "6", used: "4" },
      results: { skipped: { cancelled: 2 }, waiting: 0 },
      sent: 4,
      status: "CANCELLED",
    });
    expect(await account(shop)).toMatchObject({ balance: 16n, held: 0n });
    expect(await sendCampaigns(after, 5, shop)).toMatchObject({ sent: 0 });
    // What is over cannot be carried on or cancelled again.
    await asOwner(shop).post(`${at}/resume`).expect(409);
    await asOwner(shop).post(`${at}/cancel`).expect(409);
    expect(await texts(shop)).toHaveLength(4);
  });

  it("gives back the credit of a message the provider refused, and counts what was delivered", async () => {
    const shop = await createDemoShop(opsDb);
    const [refused] = await people(shop, 3);
    await give(shop, 3);
    const made = await started(shop);
    await sendCampaigns(DAY, 10, shop);
    let serial = 0;
    const gateway: SmsGateway = {
      name: "frog",
      send: (message) => {
        if (message.to === refused?.phone)
          return Promise.reject(
            new GatewayError("frog", "PROVIDER_FAILED", "Invalid number"),
          );
        return Promise.resolve({
          provider: "frog",
          providerMessageId: `${made.id}-${String(++serial)}`,
        });
      },
    };
    useSmsGateway(gateway);
    // Other tests' messages may be waiting too: send until ours are gone.
    for (let round = 0; round < 40; round++) {
      await sendQueuedSms(100, new Date(), shop);
      if ((await texts(shop)).every((sms) => sms.status !== "QUEUED")) break;
    }
    const delivered = (await texts(shop)).find((sms) => sms.status === "SENT");
    await opsDb.smsMessage.updateMany({
      data: { deliveredAt: new Date(), status: "DELIVERED" },
      where: { id: delivered?.id ?? "" },
    });

    expect(await read(shop, made.id)).toMatchObject({
      credits: { held: "3", used: "2" },
      results: { delivered: 1, failed: 1, waiting: 0 },
      sent: 3,
      status: "DONE",
    });
    expect(await account(shop)).toMatchObject({ balance: 1n, held: 0n });
  });
});

describe("who a message is for", () => {
  it("is chosen by branch, by product bought and by the last purchase", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    const [bought, never] = await people(shop, 2);
    await give(shop, 50);
    const record = {
      customerId: bought?.id ?? null,
      kind: "BASKET",
      lines: [
        {
          count: "1000",
          discount: "0",
          factor: "1000",
          id: newId(),
          lineTotal: "4500",
          name: "Milo 400g, piece",
          unitId: shop.variantId,
          unitPrice: "4500",
          variantId: shop.variantId,
        },
      ],
      note: null,
      number: `K7-${String(800_000 + Math.floor(Math.random() * 99_999))}`,
      overrideId: null,
      saleId: newId(),
      tenders: [
        { amount: "4500", id: newId(), method: "CASH", reference: null },
      ],
      total: "4500",
    } as unknown as SaleRecord2Wire;
    await request(app)
      .post("/v1/sync/push")
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .send({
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
    const { productId } = await withTenant(shop.businessId, (tx) =>
      tx.variant.findFirstOrThrow({
        select: { productId: true },
        where: { id: shop.variantId },
      }),
    );
    const count = async (audience: object) =>
      (await preview(shop, { audience })).recipients;

    expect(await count(everyone)).toBe(2);
    expect(await count({ branchId: shop.branchId, kind: "BRANCH" })).toBe(1);
    expect(await count({ branchId: newId(), kind: "BRANCH" })).toBe(0);
    expect(await count({ kind: "PRODUCT", productId })).toBe(1);
    expect(await count({ kind: "PRODUCT", productId: newId() })).toBe(0);
    expect(await count({ bought: true, days: 7, kind: "LAST_PURCHASE" })).toBe(
      1,
    );
    expect(await count({ bought: false, days: 7, kind: "LAST_PURCHASE" })).toBe(
      1,
    );

    const made = await started(shop, {
      audience: { bought: false, days: 7, kind: "LAST_PURCHASE" },
    });
    expect(made).toMatchObject({
      audience: "Those who have not bought in the last 7 days",
      recipients: 1,
    });
    await sendCampaigns(DAY, 10, shop);
    expect((await texts(shop)).map((sms) => sms.to)).toEqual([never?.phone]);
  });
});

describe("whose message it is", () => {
  it("cannot hold a customer of another business: the database refuses it", async () => {
    const [mine, theirs] = [
      await createDemoShop(opsDb),
      await createDemoShop(opsDb),
    ];
    await people(mine, 1);
    const [stranger] = await people(theirs, 1);
    await give(mine, 5);
    const made = await started(mine);
    const add = (businessId: string) =>
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
        await tx.campaignRecipient.create({
          data: {
            body: "Hello",
            businessId,
            campaignId: made.id,
            customerId: stranger?.id ?? "",
            id: newId(),
            segments: 1,
          },
        });
      });
    // As the campaign's business the customer is not one of its own; as the
    // customer's business the campaign is not.
    await expect(add(mine.businessId)).rejects.toThrow(/foreign key/i);
    await expect(add(theirs.businessId)).rejects.toThrow(/foreign key/i);
    // And the other business neither sees it nor can act on it.
    await asOwner(theirs).get(`/campaigns/${made.id}`).expect(404);
    await asOwner(theirs).post(`/campaigns/${made.id}/cancel`).expect(404);
    expect(
      (
        (await asOwner(theirs).get("/campaigns").expect(200)).body as {
          campaigns: CampaignRow[];
        }
      ).campaigns,
    ).toEqual([]);
  });

  it("is a manager's or the owner's to send, in their own approved business", async () => {
    const shop = await shopWithOwner(app);
    await people(shop, 1);
    await give(shop, 5);
    const body = { audience: everyone, id: newId(), sendAt: null, text: TEXT };
    const cashier = await shop.join("CASHIER");
    await cashier.as.post(`${shop.path}/campaigns`, body).expect(403);
    await cashier.as.get(`${shop.path}/campaigns`).expect(403);
    await cashier.as
      .post(`${shop.path}/campaigns/preview`, {
        audience: everyone,
        text: TEXT,
      })
      .expect(403);
    const manager = await shop.join("MANAGER");
    await manager.as.post(`${shop.path}/campaigns`, body).expect(201);
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "campaign.started", resourceId: body.id },
    });
    expect(audit).toMatchObject({
      actorId: manager.personId,
      after: { credits: "1", recipients: 1 },
    });
    const suspended = await shopWithOwner(app, { status: "SUSPENDED" });
    await people(suspended, 1);
    await give(suspended, 5);
    expect(
      code(
        await suspended.owner.as
          .post(`${suspended.path}/campaigns`, { ...body, id: newId() })
          .expect(403),
      ),
    ).toBe("BUSINESS_SUSPENDED");
  });
});

describe("a person at Omari", () => {
  it("stops a business's messages and frees them, with a reason, and records a complaint", async () => {
    const shop = await createDemoShop(opsDb);
    await people(shop, 4);
    await give(shop, 20);
    const made = await started(shop);
    await sendCampaigns(DAY, 1, shop);
    const operator = await signedInOperator(app);
    const at = `/businesses/${shop.businessId}`;

    await operator.as
      .post(`${at}/messages`, { paused: true, reason: "no" })
      .expect(400);
    await operator.as
      .post(`${at}/messages`, {
        paused: true,
        reason: "Three customers say they never agreed",
      })
      .expect(204);
    expect(await sendCampaigns(DAY, 5, shop)).toMatchObject({ sent: 0 });
    expect(await read(shop, made.id)).toMatchObject({
      heldByOmari: true,
      sent: 1,
      status: "SENDING",
    });
    expect(await preview(shop)).toMatchObject({
      paused: "Three customers say they never agreed",
    });
    expect(code(await start(shop).expect(403))).toBe("MESSAGES_PAUSED");

    await operator.as
      .post(`${at}/sms-complaints`, {
        note: "A customer on 024 says she is texted every day",
      })
      .expect(201);
    const kept = await opsDb.smsComplaint.findMany({
      where: { businessId: shop.businessId },
    });
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ recordedBy: operator.id });
    expect(
      ((await operator.as.get(at).expect(200)).body as { messages: object })
        .messages,
    ).toEqual({
      complaintNotes: [
        {
          at: expect.any(String) as string,
          id: kept[0]?.id,
          note: "A customer on 024 says she is texted every day",
        },
      ],
      complaints: 1,
      stopped: {
        at: expect.any(String) as string,
        reason: "Three customers say they never agreed",
      },
    });

    await operator.as
      .post(`${at}/messages`, {
        paused: false,
        reason: "The owner showed the consent records",
      })
      .expect(204);
    expect(await sendCampaigns(DAY, 5, shop)).toMatchObject({ sent: 3 });
    expect((await read(shop, made.id)).heldByOmari).toBe(false);
    const actions = (
      await opsDb.auditEvent.findMany({
        orderBy: { id: "asc" },
        where: {
          action: {
            in: [
              "messages.paused",
              "messages.resumed",
              "sms_complaint.recorded",
            ],
          },
          businessId: shop.businessId,
        },
      })
    ).map((event) => event.action);
    expect(actions).toEqual([
      "messages.paused",
      "sms_complaint.recorded",
      "messages.resumed",
    ]);
  });
});
