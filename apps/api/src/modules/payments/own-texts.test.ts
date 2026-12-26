import {
  newId,
  type OwnSmsView,
  type SenderIdView,
  type SmsCreditsView,
  type SmsOverview,
  type SmsUsagePage,
} from "@omari/core";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { useSmsGateway } from "../../platform/sms";
import { GatewayError, type SmsMessage } from "../../platform/sms-gateway";
import { mountRoutes } from "../../routes";
import { queueSms, sendQueuedSms } from "../messaging";
import { completeCharge } from "./platform-charge";

/*
 * What a business pays Omari for so its texts are its own: a sender name,
 * and sending through its own account at an SMS provider. Both cost a fee
 * here; the settings are every test's, so the fees are set for this file.
 */
vi.mock("../../platform/settings", async (original) => {
  const real = await original<typeof import("../../platform/settings")>();
  return {
    ...real,
    setting: (key: Parameters<typeof real.setting>[0]) =>
      key === "sms.sender_name_fee_ghs"
        ? Promise.resolve(50)
        : key === "sms.own_account_fee_ghs"
          ? Promise.resolve(120)
          : real.setting(key),
  };
});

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

const paid = async (payPath: string) => {
  const charge = await opsDb.platformCharge.findUniqueOrThrow({
    where: { payToken: payPath.replace("/pay/", "") },
  });
  return opsDb.$transaction((tx) => completeCharge(tx, charge.id, new Date()));
};
const own = async (shop: TestShop) =>
  (await shop.owner.as.get(`${shop.path}/own-sms`).expect(200))
    .body as OwnSmsView;

describe("a sender name that costs a fee", () => {
  it("is asked for once it is paid, and again without paying when it was refused", async () => {
    const shop = await shopWithOwner(app);
    const path = `${shop.path}/sender-id`;
    const first = (
      await shop.owner.as.post(path, { name: "Adwoa" }).expect(201)
    ).body as SenderIdView;
    expect(first).toMatchObject({
      fee: "5000",
      request: null,
      unpaid: { amount: "5000", name: "Adwoa" },
    });
    // Thought better of before paying: one price stands, for the new name.
    const second = (
      await shop.owner.as.post(path, { name: "Adwoa Shop" }).expect(201)
    ).body as SenderIdView;
    expect(second.unpaid?.name).toBe("Adwoa Shop");
    expect(await paid(first.unpaid?.payPath ?? "")).toBe(false);

    expect(await paid(second.unpaid?.payPath ?? "")).toBe(true);
    // Confirmed twice, it is asked for once.
    expect(await paid(second.unpaid?.payPath ?? "")).toBe(false);
    const waiting = (await shop.owner.as.get(path).expect(200))
      .body as SenderIdView;
    expect(waiting).toMatchObject({
      request: { name: "Adwoa Shop", status: "REQUESTED" },
      unpaid: null,
    });

    const request = await opsDb.senderId.findFirstOrThrow({
      where: { businessId: shop.businessId, status: "REQUESTED" },
    });
    const operator = await signedInOperator(app);
    await operator.as
      .post(`/sender-ids/${shop.businessId}/${request.id}/decision`, {
        approve: false,
        reason: "The networks refused it",
      })
      .expect(204);
    const again = (
      await shop.owner.as.post(path, { name: "Adwoas" }).expect(201)
    ).body as SenderIdView;
    expect(again).toMatchObject({
      request: { name: "Adwoas", status: "REQUESTED" },
      unpaid: null,
    });
  });
});

describe("a business's own SMS account", () => {
  const input = {
    credentials: {
      clientId: "client-1",
      clientSecret: "very-secret-9876",
      provider: "hubtel",
    },
    senderName: "Adwoa",
  };

  it("opens when paid for, then carries its messages without using Omari's credits", async () => {
    const shop = await shopWithOwner(app);
    const { businessId } = shop;
    const sent: SmsMessage[] = [];
    useSmsGateway({
      name: "hubtel",
      send: (message) => {
        if (message.body === "Refuse me")
          return Promise.reject(
            new GatewayError("hubtel", "PROVIDER_FAILED", "No credit"),
          );
        sent.push(message);
        return Promise.resolve({
          provider: "hubtel",
          providerMessageId: newId(),
        });
      },
    });
    expect(await own(shop)).toEqual({
      account: null,
      fee: "12000",
      open: false,
      unpaid: null,
    });
    await shop.owner.as.put(`${shop.path}/own-sms`, input).expect(403);
    const bought = (
      await shop.owner.as.post(`${shop.path}/own-sms/purchase`).expect(201)
    ).body as OwnSmsView;
    expect(bought.unpaid?.amount).toBe("12000");
    await paid(bought.unpaid?.payPath ?? "");

    const saved = (
      await shop.owner.as.put(`${shop.path}/own-sms`, input).expect(200)
    ).body as OwnSmsView;
    expect(saved.account).toMatchObject({
      enabled: true,
      keyHint: "9876",
      provider: "hubtel",
      senderName: "Adwoa",
    });
    // The keys are sealed where they are kept, and never come back.
    expect(JSON.stringify(saved)).not.toContain("very-secret");
    const row = await opsDb.ownSmsAccount.findUniqueOrThrow({
      where: { businessId },
    });
    expect(row.credentialsEnc).not.toContain("very-secret");

    // No credits at all, and a receipt goes; one that fails gives none back.
    const receipt = (text: string) =>
      withTenant(businessId, (tx) =>
        queueSms(tx, { businessId, kind: "RECEIPT", text, to: newPhone() }),
      );
    await receipt("Thank you");
    await receipt("Refuse me");
    expect(await sendQueuedSms(100, new Date(), shop)).toEqual({
      failed: 1,
      sent: 1,
    });
    expect(sent).toEqual([
      expect.objectContaining({ body: "Thank you", senderId: "Adwoa" }),
    ]);
    const credits = (
      await shop.owner.as.get(`${shop.path}/sms-credits`).expect(200)
    ).body as SmsCreditsView;
    expect(credits).toMatchObject({ available: "0", entries: [] });

    // The console counts them apart from Omari's own.
    const operator = await signedInOperator(app);
    await opsDb.business.update({
      data: { name: `Own texts ${businessId}` },
      where: { id: businessId },
    });
    const usage = (
      await operator.as.get(`/sms/usage?search=${businessId}`).expect(200)
    ).body as SmsUsagePage;
    expect(usage).toMatchObject({
      rows: [
        {
          own: "hubtel",
          ownSent: 1,
          paid: "12000",
          senderName: "Adwoa",
          used: 0,
        },
      ],
      total: 1,
    });
    const overview = (await operator.as.get("/sms").expect(200))
      .body as SmsOverview;
    expect(overview.accounts.map(({ provider }) => provider)).toEqual([
      "arkesel",
      "frog",
      "hubtel",
    ]);

    // Switched off, a receipt needs Omari's credits again.
    await shop.owner.as
      .put(`${shop.path}/own-sms/enabled`, { enabled: false })
      .expect(200);
    await expect(receipt("Thank you")).rejects.toMatchObject({
      code: "INSUFFICIENT_SMS_CREDITS",
    });
    // Removed, the keys are gone and what was paid for stands.
    await shop.owner.as.post(`${shop.path}/own-sms/remove`).expect(200);
    expect(await own(shop)).toMatchObject({ account: null, open: true });
  });

  it("refuses keys its provider refuses, and is the owner's alone", async () => {
    const shop = await shopWithOwner(app);
    const bought = (
      await shop.owner.as.post(`${shop.path}/own-sms/purchase`).expect(201)
    ).body as OwnSmsView;
    await paid(bought.unpaid?.payPath ?? "");
    useSmsGateway({
      checkCredential: () =>
        Promise.reject(
          new GatewayError("hubtel", "PROVIDER_FAILED", "wrong key"),
        ),
      name: "hubtel",
      send: () => Promise.reject(new Error("never")),
    });
    const refused = await shop.owner.as.put(`${shop.path}/own-sms`, input);
    // Signing people up below sends them a code, which must go.
    useSmsGateway(undefined);
    expect(refused.status).toBe(422);
    expect(await own(shop)).toMatchObject({ account: null });

    const manager = await shop.join("MANAGER");
    await manager.as.get(`${shop.path}/own-sms`).expect(403);
    const other = await shopWithOwner(app);
    await other.owner.as.get(`${shop.path}/own-sms`).expect(404);
    const reader = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    await reader.as.get("/sms").expect(403);
    // No provider has keys here, so nobody can send Omari's texts to one.
    const operator = await signedInOperator(app);
    await operator.as
      .put("/sms/route", { backup: null, primary: "frog" })
      .expect(400);
  });
});
