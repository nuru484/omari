import { issueWords, newId, type PayView } from "@omari/core";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import { searchLocal } from "../../../../mobile/src/lib/catalogue-local";
import {
  addItem,
  changeLine,
  emptyDraft,
  readDraft,
  saleDetail,
  writeDraft,
} from "../../../../mobile/src/lib/counter";
import {
  cancelDigitalSale,
  checkPayment,
  createDigitalFromDraft,
  createDigitalSale,
  paymentView,
} from "../../../../mobile/src/lib/digital";
import {
  linkAmount,
  owesLine,
  repaymentMessage,
  repaymentUrl,
} from "../../../../mobile/src/lib/credit";
import { createManage } from "../../../../mobile/src/lib/manage";
import { issueAbout } from "../../../../mobile/src/lib/payouts";
import { listSales, listVariants } from "../../../../mobile/src/lib/sales";
import { syncNow } from "../../../../mobile/src/lib/sync";
import { testDb } from "../../../../mobile/test/node-db";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { expireSales } from "./expire-sales.usecase";
import { settleCharge, signedEvent } from "./infra/memory-provider";
import { sweepAttempts } from "./sweep.usecase";

/*
 * The walking skeleton's digital path (build plan 0.8): the phone's own
 * code makes the sale, the customer pays through the payment page's API,
 * the provider confirms with a signed event over HTTP, and the phone hears
 * Paid from the server. Only the native shell and the page's HTML are
 * missing.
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
  await opsDb.$disconnect();
});

const json = { "Content-Type": "application/json" };

describe("a phone taking a mobile money payment", () => {
  it("shows Paid only after the provider's signed event, and stock moves once", async () => {
    const shop = await createDemoShop(opsDb, { name: "Adwoa's Provisions" });
    const phone = await testDb();
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    await syncNow(phone, api);
    const [milo] = await listVariants(phone);
    if (!milo) throw new Error("no product pulled");

    // The cashier picks QR: the sale exists on the server, unpaid.
    const sale = await createDigitalSale(phone, api, "K7", [
      { quantity: "2000", variantId: milo.id },
    ]);
    expect(await checkPayment(phone, api, sale.id)).toBe("PAYABLE");

    // The customer scans, sees who they are paying, and enters a number.
    const page = `${baseUrl}/v1/pay/${sale.payToken ?? ""}`;
    const shown = (await (await fetch(page)).json()) as PayView;
    expect(shown).toEqual({
      amount: "9000",
      business: "Adwoa's Provisions",
      items: [{ count: "2000", lineTotal: "9000", name: "Milo 400g" }],
      logoUrl: null,
      number: sale.number,
      paused: false,
      purpose: "SALE",
      receiptPath: null,
      saleTotal: "9000",
      state: "PAYABLE",
    });
    const started = await fetch(`${page}/attempts`, {
      body: JSON.stringify({ msisdn: "024 123 4567", network: "MTN" }),
      headers: json,
      method: "POST",
    });
    expect(started.status).toBe(202);
    // A prompt is out. The cashier's phone must not say Paid yet.
    expect(await checkPayment(phone, api, sale.id)).toBe("WAITING");

    // The customer approves, and the provider tells the server.
    const { requestReference } = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        select: { requestReference: true },
      }),
    );
    const event = signedEvent(process.env.MEMORY_PROVIDER_SECRET ?? "", {
      amount: 9000n,
      kind: "charge.success",
      reference: requestReference,
    });
    const delivered = await fetch(`${baseUrl}/v1/webhooks/memory`, {
      body: event.body,
      headers: { ...json, "X-Omari-Signature": event.signature },
      method: "POST",
    });
    expect(delivered.status).toBe(200);

    expect(await checkPayment(phone, api, sale.id)).toBe("PAID");
    expect(await listSales(phone)).toMatchObject([
      { number: sale.number, payState: "PAID" },
    ]);
    // The next sync brings the stock the server deducted.
    await syncNow(phone, api);
    expect((await listVariants(phone))[0]?.onHand).toBe("18000");
  });

  it("cannot start a digital sale in airplane mode, and keeps nothing", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = await testDb();
    await syncNow(
      phone,
      createApi({ appVersion: "0.1.0", baseUrl, token: shop.deviceToken }),
    );
    const [milo] = await listVariants(phone);
    if (!milo) throw new Error("no product pulled");
    const airplane = createApi({
      appVersion: "0.1.0",
      baseUrl: "http://127.0.0.1:9",
      timeoutMs: 500,
      token: shop.deviceToken,
    });

    await expect(
      createDigitalSale(phone, airplane, "K7", [
        { quantity: "1000", variantId: milo.id },
      ]),
    ).rejects.toMatchObject({ code: "OFFLINE" });
    expect(await listSales(phone)).toEqual([]);
  });

  it("takes mobile money for a discounted basket with cash beside it, and says what to hand back when one is cancelled", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 5_000n });
    const phone = await testDb();
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    await syncNow(phone, api);
    const [milo] = await searchLocal(phone, "milo");
    if (!milo) throw new Error("no product pulled");
    const basket = async (pieces = 3) => {
      let draft = addItem(emptyDraft(), milo);
      draft = changeLine(draft, draft.lines[0]?.id ?? "", {
        count: String(pieces * 1000),
        discount: "500",
      });
      await writeDraft(phone, draft);
    };
    const cash = () => [
      { amount: "5000", id: newId(), method: "CASH" as const, reference: null },
    ];

    // Three Milo, five cedis off: GHS 130.00. Fifty in cash, the rest by QR.
    await basket();
    const sale = await createDigitalFromDraft(phone, api, "K7", cash());
    expect(sale).toMatchObject({ payState: "PAYABLE", total: "13000" });
    // The basket is gone from the counter; the sale is on the server.
    expect((await readDraft(phone)).lines).toEqual([]);
    const waiting = await paymentView(phone, api, sale.id);
    expect(waiting).toMatchObject({
      amount: "8000",
      giveBack: [],
      state: "PAYABLE",
    });
    expect(waiting.saleCode).toMatch(/^\d{6}$/);
    expect(new Date(waiting.expiresAt ?? 0).getTime()).toBeGreaterThan(
      Date.now(),
    );
    // The server holds the three; nothing has left the shelf.
    const held = () =>
      withTenant(shop.businessId, (tx) =>
        tx.stockPosition.findFirstOrThrow({
          select: { onHand: true, reserved: true },
          where: { variantId: shop.variantId },
        }),
      );
    expect(await held()).toEqual({ onHand: 5_000n, reserved: 3_000n });

    // A second such basket cannot be promised the same goods: two are free.
    await basket();
    await expect(
      createDigitalFromDraft(phone, api, "K7", []),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    // Refused, nothing was kept, and the basket is still there to sell for cash.
    expect((await readDraft(phone)).lines).toHaveLength(1);
    expect(await listSales(phone)).toHaveLength(1);

    // The customer pays the QR's part.
    const page = `${baseUrl}/v1/pay/${sale.payToken ?? ""}`;
    await fetch(`${page}/attempts`, {
      body: JSON.stringify({ msisdn: "024 123 4567", network: "MTN" }),
      headers: json,
      method: "POST",
    });
    // While they are approving, the cashier cannot cancel.
    await expect(cancelDigitalSale(phone, api, sale.id)).rejects.toMatchObject({
      code: "ATTEMPT_IN_PROGRESS",
    });
    const attempt = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { tender: { saleId: sale.id } },
      }),
    );
    expect(attempt.amount).toBe(8000n);
    const event = signedEvent(process.env.MEMORY_PROVIDER_SECRET ?? "", {
      amount: 8000n,
      kind: "charge.success",
      reference: attempt.requestReference,
    });
    await fetch(`${baseUrl}/v1/webhooks/memory`, {
      body: event.body,
      headers: { ...json, "X-Omari-Signature": event.signature },
      method: "POST",
    });
    expect(await paymentView(phone, api, sale.id)).toMatchObject({
      expiresAt: null,
      state: "PAID",
    });
    expect(await held()).toEqual({ onHand: 2_000n, reserved: 0n });
    // The phone shows the sale whole, cash and QR, from its own store.
    expect((await saleDetail(phone, sale.id))?.record).toMatchObject({
      lines: [{ count: "3000", discount: "500", lineTotal: "13000" }],
      tenders: [
        { amount: "5000", method: "CASH" },
        { amount: "8000", method: "QR" },
      ],
    });

    // Another, the last two, with cash in hand, that the customer walks away from.
    await basket(2);
    await createDigitalFromDraft(phone, api, "K7", cash()).then(
      async (second) => {
        expect(await held()).toEqual({ onHand: 2_000n, reserved: 2_000n });
        const ended = await cancelDigitalSale(phone, api, second.id);
        expect(ended).toMatchObject({
          giveBack: [{ amount: "5000", method: "CASH" }],
          state: "EXPIRED",
        });
        expect(await held()).toEqual({ onHand: 2_000n, reserved: 0n });
      },
    );
  });
});

describe("a phone deciding a late payment", () => {
  it("shows the issue in plain words, completes the sale on the manager's word, and shows the money as not yet paid out", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = await testDb();
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    const manage = createManage({
      request: (method, path, body) => api.request(method, path, body),
    });
    await syncNow(phone, api);
    const [milo] = await listVariants(phone);
    if (!milo) throw new Error("no product pulled");
    const sale = await createDigitalSale(phone, api, "K7", [
      { quantity: "2000", variantId: milo.id },
    ]);
    await fetch(`${baseUrl}/v1/pay/${sale.payToken ?? ""}/attempts`, {
      body: JSON.stringify({ msisdn: "024 555 1267", network: "MTN" }),
      headers: json,
      method: "POST",
    });
    const { requestReference } = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        select: { requestReference: true },
      }),
    );
    // The sale runs out of time unpaid; then the customer approves after all.
    await withTenant(shop.businessId, (tx) =>
      tx.sale.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
        where: { id: sale.id },
      }),
    );
    const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
    settleCharge(SECRET, requestReference, "failed");
    await sweepAttempts(new Date(Date.now() + 31_000), shop);
    await expireSales(new Date(), shop);
    const late = settleCharge(SECRET, requestReference, "succeeded");
    await fetch(`${baseUrl}/v1/webhooks/memory`, {
      body: late.body,
      headers: { ...json, "X-Omari-Signature": late.signature },
      method: "POST",
    });
    // Money came for a sale that could not complete: the phone is told
    // neither Paid nor to charge again, until a person has decided.
    expect(await checkPayment(phone, api, sale.id)).toBe("WAITING");

    const { issues } = await manage.issues(shop.businessId, "OPEN");
    expect(issues).toMatchObject([
      {
        amount: "9000",
        canComplete: true,
        kind: "LATE_SUCCESS",
        owner: "MERCHANT",
        sale: { number: sale.number },
      },
    ]);
    const [issue] = issues;
    if (!issue) throw new Error("no issue");
    expect(issueWords(issue.kind).title).toBe("Paid late");
    expect(issueAbout(issue)).toBe(`GHS 90.00, sale ${sale.number}`);

    const decided = await manage.chooseLate(shop.businessId, issue.id, {
      choice: "COMPLETE",
    });
    expect(decided).toMatchObject({
      resolution: "SALE_COMPLETED",
      status: "RESOLVED",
    });
    expect((await manage.issues(shop.businessId, "OPEN")).issues).toEqual([]);
    expect(await manage.issue(shop.businessId, issue.id)).toMatchObject({
      status: "RESOLVED",
    });
    // The phone hears Paid for the sale it had seen expire.
    expect(await checkPayment(phone, api, sale.id)).toBe("PAID");
    // Paid, and on its way to the wallet: one payment pending, none paid out.
    const payouts = await manage.payouts(shop.businessId);
    expect(payouts.payouts).toEqual([]);
    expect(payouts.pending.payments).toBe(1);
    expect(BigInt(payouts.pending.amount)).toBeGreaterThan(0n);
    expect(payouts.checking).toEqual({ amount: "0", payments: 0 });
  });
});

describe("a phone asking a customer to pay what they owe", () => {
  it("makes a link to share, and sees the balance fall once the customer has paid", async () => {
    const shop = await createDemoShop(opsDb, { name: "Hafsa Stores" });
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    const manage = createManage({
      request: (method, path, body) => api.request(method, path, body),
    });
    // Kwame bought GHS 150.00 on credit.
    const customerId = newId();
    await withTenant(shop.businessId, async (tx) => {
      await tx.customer.create({
        data: {
          balance: 15_000n,
          businessId: shop.businessId,
          id: customerId,
          name: "Kwame Mensah",
          phone: `+23320${String(Date.now()).slice(-7)}`,
        },
      });
      await tx.creditEntry.create({
        data: {
          amount: 15_000n,
          businessId: shop.businessId,
          customerId,
          id: newId(),
          occurredAt: new Date(),
          type: "CHARGE",
        },
      });
    });
    const before = await manage.repayment(shop.businessId, customerId);
    expect(owesLine(before.balance)).toBe("Owes GHS 150.00");
    expect(before.link).toBeNull();

    // The cashier asks for GHS 100.00 of it.
    const amount = linkAmount("100", before.balance);
    const made = await manage.askRepayment(
      shop.businessId,
      customerId,
      amount ?? undefined,
    );
    const link = made.link;
    if (!link) throw new Error("no link");
    const url = repaymentUrl(`${baseUrl}/pay`, link.path);
    expect(repaymentMessage("Hafsa Stores", link, url)).toContain(
      `pay GHS 100.00 of what you owe by mobile money here: ${url}`,
    );

    // The customer opens it and pays; the provider confirms.
    const page = `${baseUrl}/v1${link.path}`;
    expect(((await (await fetch(page)).json()) as PayView).purpose).toBe(
      "CREDIT_REPAYMENT",
    );
    await fetch(`${page}/attempts`, {
      body: JSON.stringify({ msisdn: "024 555 1367", network: "MTN" }),
      headers: json,
      method: "POST",
    });
    expect(
      (await manage.repayment(shop.businessId, customerId)).link?.state,
    ).toBe("PAYING");
    const { requestReference } = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        select: { requestReference: true },
      }),
    );
    const paid = settleCharge(
      process.env.MEMORY_PROVIDER_SECRET ?? "",
      requestReference,
      "succeeded",
    );
    await fetch(`${baseUrl}/v1/webhooks/memory`, {
      body: paid.body,
      headers: { ...json, "X-Omari-Signature": paid.signature },
      method: "POST",
    });

    const after = await manage.repayment(shop.businessId, customerId);
    expect(owesLine(after.balance)).toBe("Owes GHS 50.00");
    expect(after.link).toBeNull();
  });
});
