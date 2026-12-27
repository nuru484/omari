import { newId } from "@omari/core";
import { afterAll, expect, it } from "vitest";

import { ownerDb } from "../../test/db";
import { newPhone } from "../../test/person";
import { createDemoShop } from "../dev/demo-shop";
import { appDb, opsDb, withTenant } from "./db";
import { sweepRetention } from "./retention";

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

it("drops USSD sessions after 90 days and the words of texts after a year, and keeps the rest", async () => {
  const { businessId } = await createDemoShop(opsDb);
  const ussd = (createdAt: Date) => ({
    createdAt,
    gateway: "memory",
    gatewaySessionId: newId(),
    id: newId(),
    msisdn: newPhone(),
    network: "MTN" as const,
  });
  const sessions = [ussd(ago(91)), ussd(ago(89))];
  await opsDb.ussdSession.createMany({ data: sessions });

  const text = (createdAt: Date, status: "QUEUED" | "SENT") => ({
    body: "You owe GHS 20",
    businessId,
    createdAt,
    id: newId(),
    kind: "REMINDER" as const,
    segments: 1,
    // Due long after this test, so nothing sends it.
    notBefore: ago(-365),
    status,
    to: newPhone(),
  });
  const texts = [
    text(ago(370), "SENT"),
    text(ago(360), "SENT"),
    text(ago(370), "QUEUED"),
  ];
  const customerId = newId();
  const campaign = (finishedAt: Date) => ({
    audience: { kind: "ALL" },
    body: "New stock",
    businessId,
    createdBy: newId(),
    finishedAt,
    held: 0n,
    id: newId(),
    recipients: 1,
    sendAt: finishedAt,
    status: "DONE" as const,
  });
  const campaigns = [campaign(ago(370)), campaign(ago(360))];
  const recipients = campaigns.map((one) => ({
    body: "New stock, Abena",
    businessId,
    campaignId: one.id,
    customerId,
    id: newId(),
    segments: 1,
    status: "SENT" as const,
  }));
  await withTenant(businessId, async (tx) => {
    await tx.smsMessage.createMany({ data: texts });
    await tx.customer.create({
      data: { businessId, id: customerId, name: "Abena", phone: newPhone() },
    });
    await tx.campaign.createMany({ data: campaigns });
    await tx.campaignRecipient.createMany({ data: recipients });
  });

  await sweepRetention();

  const left = await opsDb.ussdSession.findMany({
    select: { id: true },
    where: { id: { in: sessions.map((one) => one.id) } },
  });
  expect(left).toEqual([{ id: sessions[1]?.id }]);
  // Rows made in one instant have no order of their own: each by its id.
  const bodies = (
    of: readonly { id: string }[],
    rows: readonly { body: string; id: string }[],
  ) => of.map(({ id }) => rows.find((row) => row.id === id)?.body);
  const where = { businessId };
  const messages = await opsDb.smsMessage.findMany({ where });
  expect(bodies(texts, messages)).toEqual([
    "",
    "You owe GHS 20",
    "You owe GHS 20",
  ]);
  expect(messages.map((one) => one.to).sort()).toEqual(
    texts.map((one) => one.to).sort(),
  );
  expect(bodies(campaigns, await opsDb.campaign.findMany({ where }))).toEqual([
    "",
    "New stock",
  ]);
  expect(
    bodies(recipients, await opsDb.campaignRecipient.findMany({ where })),
  ).toEqual(["", "New stock, Abena"]);
});

it("drops what a provider sent after seven years, and lets nobody drop it before six", async () => {
  const event = (receivedAt: Date) => ({
    id: newId(),
    processedAt: receivedAt,
    provider: "memory",
    rawBody: "{}",
    receivedAt,
    signatureValid: true,
  });
  const [old, kept] = [event(ago(7 * 366)), event(ago(6 * 366))];
  const fresh = event(ago(1));
  await appDb.providerEvent.createMany({ data: [old, kept, fresh] });

  await sweepRetention();

  const ids = [old.id, kept.id, fresh.id];
  const left = await opsDb.providerEvent.findMany({
    select: { id: true },
    where: { id: { in: ids } },
  });
  expect(left.map((one) => one.id).sort()).toEqual([kept.id, fresh.id].sort());
  await expect(
    opsDb.$executeRaw`DELETE FROM provider_event WHERE id = ${fresh.id}::uuid`,
  ).rejects.toThrow("at least six years");
});
