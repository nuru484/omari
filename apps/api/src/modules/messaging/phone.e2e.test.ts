import { newId } from "@omari/core";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { approvedShop, phoneAt } from "../../../test/phones";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { sendCampaigns } from "./campaigns.usecase";
import { addCredits } from "./credits.usecase";

/*
 * The phone's own calls for messages to customers against the real API
 * over HTTP (build plan 6.7, UI-SPEC items 198 to 203): only the screens
 * are missing.
 */
const server = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
}).listen(0);
let baseUrl = "";

beforeAll(() => {
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  server.close();
  await Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]);
});

// Ten in the morning, Ghana time, after this moment.
const DAY = new Date();
DAY.setUTCDate(DAY.getUTCDate() + 1);
DAY.setUTCHours(10, 0, 0, 0);

describe("an owner's phone and a message to customers", () => {
  it("counts who it is for, sends it, shows what became of it, and cancels the rest", async () => {
    const phone = await phoneAt(baseUrl);
    const shop = await approvedShop(phone.personId);
    const { businessId } = shop;
    await withTenant(businessId, async (tx) => {
      await tx.customer.createMany({
        data: ["Abena", "Kofi", "Esi"].map((name) => ({
          businessId,
          consent: "GRANTED" as const,
          id: newId(),
          name,
          phone: newPhone(),
        })),
      });
      await addCredits(tx, "GRANT", { businessId, credits: 10n });
    });
    const audience = { kind: "ALL" } as const;
    const text = "Hello {name}, we open early on Saturday.";

    expect(
      await phone.manage.previewCampaign(businessId, { audience, text }),
    ).toMatchObject({ credits: "3", recipients: 3, short: "0" });
    const id = newId();
    const made = await phone.manage.startCampaign(businessId, {
      audience,
      id,
      sendAt: null,
      text,
    });
    expect(made).toMatchObject({ id, recipients: 3, status: "SENDING" });
    expect((await phone.manage.campaigns(businessId)).campaigns).toMatchObject([
      { id, recipients: 3, sent: 0 },
    ]);

    await sendCampaigns(DAY, 1, { businessId });
    expect(await phone.manage.campaign(businessId, id)).toMatchObject({
      results: { waiting: 2 },
      sent: 1,
    });
    expect(
      await phone.manage.changeCampaign(businessId, id, "pause"),
    ).toMatchObject({ pausedFor: "OWNER", status: "PAUSED" });
    expect(
      await phone.manage.changeCampaign(businessId, id, "resume"),
    ).toMatchObject({ status: "SENDING" });
    expect(
      await phone.manage.changeCampaign(businessId, id, "cancel"),
    ).toMatchObject({
      credits: { held: "3", used: "1" },
      results: { skipped: { cancelled: 2 } },
      status: "CANCELLED",
    });
    // The credits it did not use are the business's again.
    expect(await phone.manage.smsCredits(businessId)).toMatchObject({
      available: "9",
      held: "0",
    });
  });

  it("reminds a customer of what they owe, once a day, and everyone who owes", async () => {
    const phone = await phoneAt(baseUrl);
    const { businessId } = await approvedShop(phone.personId);
    const debtors = [newId(), newId()];
    await withTenant(businessId, async (tx) => {
      for (const id of debtors) {
        await tx.customer.create({
          data: {
            balance: 2_500n,
            businessId,
            id,
            name: "Kwame",
            phone: newPhone(),
          },
        });
        await tx.creditEntry.create({
          data: {
            amount: 2_500n,
            businessId,
            customerId: id,
            id: newId(),
            occurredAt: new Date(),
            type: "CHARGE",
          },
        });
      }
      await addCredits(tx, "GRANT", { businessId, credits: 5n });
    });
    const [first = ""] = debtors;

    const preview = await phone.manage.reminderPreview(businessId, first);
    expect(preview).toMatchObject({
      available: "5",
      credits: 1,
      remindedAt: null,
    });
    expect(preview.text).toContain("you owe GHS 25.00");
    expect(await phone.manage.sendReminder(businessId, first)).toMatchObject({
      sent: 1,
    });
    await expect(
      phone.manage.sendReminder(businessId, first),
    ).rejects.toMatchObject({ code: "ALREADY_REMINDED" });
    expect(await phone.manage.remindersPreview(businessId)).toMatchObject({
      credits: "1",
      customers: 1,
      reminded: 1,
      short: "0",
    });
    expect(await phone.manage.sendReminders(businessId)).toMatchObject({
      reminded: 1,
      sent: 1,
    });
    expect(await phone.manage.smsCredits(businessId)).toMatchObject({
      available: "3",
    });
  });
});
