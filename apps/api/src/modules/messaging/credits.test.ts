import { newId, type SmsCreditsView, type SmsPackRow } from "@omari/core";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { useSmsGateway } from "../../platform/sms";
import { GatewayError, type SmsGateway } from "../../platform/sms-gateway";
import { mountRoutes } from "../../routes";
import {
  addCredits,
  consumeCredits,
  holdCredits,
  releaseCredits,
} from "./credits.usecase";
import { queueSms, sendQueuedSms } from "./sms.usecase";

/*
 * SMS credits (design 7.21, build plan 6.5): a ledger that is only added
 * to, holds for campaigns, a credit a part for receipts and reminders, and
 * a balance that never goes below nothing whatever happens at once (INV-14).
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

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

const view = async (shop: TestShop) =>
  (await shop.owner.as.get(`${shop.path}/sms-credits`).expect(200))
    .body as SmsCreditsView;
const give = (shop: TestShop, credits: number, reference?: string) =>
  withTenant(shop.businessId, (tx) =>
    addCredits(tx, "GRANT", {
      businessId: shop.businessId,
      credits: BigInt(credits),
      ...(reference ? { reference } : {}),
    }),
  );
const receipt = (
  shop: TestShop,
  text = "Thank you. GHS 45.00 paid.",
  to = newPhone(),
) =>
  withTenant(shop.businessId, (tx) =>
    queueSms(tx, { businessId: shop.businessId, kind: "RECEIPT", text, to }),
  );
const entries = async (shop: TestShop) =>
  (await view(shop)).entries.map((entry) => `${entry.type} ${entry.credits}`);
const account = (shop: TestShop) =>
  withTenant(shop.businessId, (tx) =>
    tx.smsCreditAccount.findUniqueOrThrow({
      where: { businessId: shop.businessId },
    }),
  );

describe("a business's SMS credits", () => {
  it("are used a credit a part by a receipt, and never by Omari's own notices", async () => {
    const shop = await shopWithOwner(app);
    expect(await view(shop)).toMatchObject({
      available: "0",
      entries: [],
      held: "0",
    });
    // With none, a receipt is refused before anything is written.
    await expect(receipt(shop)).rejects.toMatchObject({
      code: "INSUFFICIENT_SMS_CREDITS",
    });
    await give(shop, 10);
    await receipt(shop);
    // Two parts cost two.
    await receipt(shop, "A".repeat(200));
    expect((await view(shop)).available).toBe("7");
    expect(await entries(shop)).toEqual(["CONSUME 2", "CONSUME 1", "GRANT 10"]);
    // A notice is Omari's own cost.
    await withTenant(shop.businessId, (tx) =>
      queueSms(tx, {
        businessId: shop.businessId,
        kind: "NOTICE",
        text: "Hello",
        to: newPhone(),
      }),
    );
    expect((await view(shop)).available).toBe("7");
  });

  it("come back, once, when the message then fails to send", async () => {
    const shop = await shopWithOwner(app);
    await give(shop, 3);
    const to = newPhone();
    const refusing: SmsGateway = {
      name: "frog",
      send: (message) =>
        message.to === to
          ? Promise.reject(
              new GatewayError("frog", "PROVIDER_FAILED", "Frog is down"),
            )
          : Promise.resolve({ provider: "frog", providerMessageId: newId() }),
    };
    useSmsGateway(refusing);
    const queued = await receipt(shop, "Thank you", to);
    expect((await view(shop)).available).toBe("2");
    for (let round = 0; round < 50; round++) {
      await sendQueuedSms(100, new Date(), shop);
      const message = await withTenant(shop.businessId, (tx) =>
        tx.smsMessage.findFirstOrThrow({ where: { id: queued.id } }),
      );
      if (message.status === "FAILED") break;
    }
    expect((await view(shop)).available).toBe("3");
    expect(await entries(shop)).toEqual(["REFUND 1", "CONSUME 1", "GRANT 3"]);
  });

  it("are set aside for a campaign, used from what was set aside, and freed again", async () => {
    const shop = await shopWithOwner(app);
    const { businessId } = shop;
    await give(shop, 10);
    const campaign = newId();
    const inside = <T>(work: Parameters<typeof withTenant<T>>[1]) =>
      withTenant(businessId, work);
    await inside((tx) =>
      holdCredits(tx, { businessId, credits: 6n, reference: campaign }),
    );
    // Held twice under one reference, it is held once.
    await inside((tx) =>
      holdCredits(tx, { businessId, credits: 6n, reference: campaign }),
    );
    expect(await view(shop)).toMatchObject({ available: "4", held: "6" });
    // What is set aside cannot be set aside or spent again.
    await expect(
      inside((tx) => holdCredits(tx, { businessId, credits: 5n })),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_SMS_CREDITS" });
    await expect(receipt(shop, "A".repeat(700))).rejects.toMatchObject({
      code: "INSUFFICIENT_SMS_CREDITS",
    });
    // Three messages of the campaign go, each used once.
    for (const message of ["m1", "m2", "m3", "m3"])
      expect(
        await inside((tx) =>
          consumeCredits(
            tx,
            { businessId, credits: 1n, reference: message },
            "HOLD",
          ),
        ),
      ).toBe(true);
    expect(await view(shop)).toMatchObject({ available: "4", held: "3" });
    // The campaign ends: what it did not use is free again. Asking for
    // more than is held frees only what is.
    await inside((tx) =>
      releaseCredits(tx, { businessId, credits: 9n, reference: campaign }),
    );
    expect(await view(shop)).toMatchObject({ available: "7", held: "0" });
    expect(await account(shop)).toMatchObject({ balance: 7n, held: 0n });
  });

  it("are added once for the same cause", async () => {
    const shop = await shopWithOwner(app);
    const charge = newId();
    expect(await give(shop, 100, charge)).toBe(true);
    expect(await give(shop, 100, charge)).toBe(false);
    expect((await view(shop)).available).toBe("100");
  });
});

describe("INVARIANT (INV-14): the SMS credit balance is never negative", () => {
  it("lets exactly as many spend at once as there are credits", async () => {
    const shop = await shopWithOwner(app);
    await give(shop, 5);
    const tries = await Promise.allSettled(
      Array.from({ length: 20 }, () => receipt(shop)),
    );
    expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(5);
    for (const one of tries)
      if (one.status === "rejected")
        expect(one.reason).toMatchObject({ code: "INSUFFICIENT_SMS_CREDITS" });
    expect(await account(shop)).toMatchObject({ balance: 0n, held: 0n });
    expect(
      await withTenant(shop.businessId, (tx) => tx.smsMessage.count()),
    ).toBe(5);
  });

  it("holds no more at once than is free, and the database refuses what the code might miss", async () => {
    const shop = await shopWithOwner(app);
    const { businessId } = shop;
    await give(shop, 10);
    const holds = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        withTenant(businessId, (tx) =>
          holdCredits(tx, { businessId, credits: 3n, reference: newId() }),
        ),
      ),
    );
    expect(holds.filter((one) => one.status === "fulfilled")).toHaveLength(3);
    expect(await account(shop)).toMatchObject({ balance: 10n, held: 9n });
    // Behind the ledger's back, the database still refuses it.
    await expect(
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
        await tx.smsCreditAccount.update({
          data: { balance: -1n },
          where: { businessId },
        });
      }),
    ).rejects.toThrow();
    await expect(
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
        await tx.smsCreditAccount.update({
          data: { held: 11n },
          where: { businessId },
        });
      }),
    ).rejects.toThrow();
  });
});

describe("SMS credits in the console", () => {
  it("sets the packs on sale and gives a business credits with a reason", async () => {
    const shop = await shopWithOwner(app);
    const operator = await signedInOperator(app);
    const name = `Starter ${newId().slice(-6)}`;
    // The console lists the first hundred, and this database keeps the packs
    // of every run before: they stand behind this one.
    await opsDb.smsCreditPack.updateMany({
      data: { position: 50 },
      where: { name: { startsWith: "Starter " } },
    });
    const made = (
      await operator.as
        .post("/sms-packs", {
          active: true,
          credits: 500,
          name,
          position: 1,
          price: "2500",
        })
        .expect(201)
    ).body as { id: string };
    const listed = async () =>
      (
        (await operator.as.get("/sms-packs").expect(200)).body as {
          packs: SmsPackRow[];
        }
      ).packs.find((pack) => pack.id === made.id);
    expect(await listed()).toMatchObject({ credits: 500, name, price: "2500" });
    // On sale, the business sees it; taken off sale, it does not.
    expect((await view(shop)).packs.some((pack) => pack.id === made.id)).toBe(
      true,
    );
    await operator.as
      .put(`/sms-packs/${made.id}`, {
        active: false,
        credits: 500,
        name,
        position: 1,
        price: "3000",
      })
      .expect(200);
    expect(await listed()).toMatchObject({ active: false, price: "3000" });
    expect((await view(shop)).packs.some((pack) => pack.id === made.id)).toBe(
      false,
    );
    expect(
      (
        await operator.as.post("/sms-packs", {
          active: true,
          credits: 0,
          name,
          position: 1,
          price: "100",
        })
      ).status,
    ).toBe(400);

    const grant = `/businesses/${shop.businessId}/sms-credits`;
    expect(
      (await operator.as.post(grant, { credits: 50, reason: "" })).status,
    ).toBe(400);
    await operator.as
      .post(grant, { credits: 50, reason: "Welcome allowance for the pilot" })
      .expect(204);
    const after = await view(shop);
    expect(after.available).toBe("50");
    expect(after.entries[0]).toMatchObject({
      credits: "50",
      note: "Welcome allowance for the pilot",
      type: "GRANT",
    });
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "sms_credits.granted", resourceId: shop.businessId },
    });
    expect(audit.reason).toBe("Welcome allowance for the pilot");
    // Not for an operator without the permission, nor for a business that is not there.
    const reader = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    expect(
      (await reader.as.post(grant, { credits: 1, reason: "Test" })).status,
    ).toBe(403);
    expect((await reader.as.get("/sms-packs")).status).toBe(403);
    expect(
      (
        await operator.as.post(`/businesses/${newId()}/sms-credits`, {
          credits: 1,
          reason: "Nobody",
        })
      ).status,
    ).toBe(404);
  });

  it("shows credits only to who runs messages, in their own business", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    expect((await cashier.as.get(`${shop.path}/sms-credits`)).status).toBe(403);
    const other = await shopWithOwner(app);
    expect((await other.owner.as.get(`${shop.path}/sms-credits`)).status).toBe(
      404,
    );
  });
});
