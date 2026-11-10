import { type DigitalSaleRecordWire, newId } from "@omari/core";
import { randomInt, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { dispatchUssdCharges } from "./dispatch.usecase";
import { SCREEN, USSD_MESSAGE_MAX } from "./domain/menu";
import { signUssd } from "./infra/memory-gateway";

// Six wrong codes an hour and three prompts in ten minutes for a number
// here, so both limits can be met; the shared database has them wide.
const paused = vi.hoisted(() => ({ now: false }));
vi.mock("../../platform/settings", async (original) => {
  const actual = await original<typeof import("../../platform/settings")>();
  const HERE: Record<string, number> = {
    "pay.prompts_per_10_minutes.number": 3,
    "ussd.wrong_codes_per_hour": 6,
  };
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      key === "pay.provider_paused"
        ? Promise.resolve(paused.now ? 1 : 0)
        : key in HERE
          ? Promise.resolve(HERE[key])
          : actual.setting(key),
  };
});

/*
 * Paying by USSD (design 7.14, build plan 4.7, scenario S8), through the
 * memory gateway: the menu a customer walks, the charge sent only after
 * the session has closed, and what a keypad may not be used for.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

/**
 * A number nobody else in this database dials from. It ends 67: the memory
 * provider scripts some endings (01 is refused, 02 is lost), never this one.
 */
const dialler = () => `+23324${String(randomInt(100_000)).padStart(5, "0")}67`;

interface Reply {
  end: boolean;
  message: string;
}

/** One callback from the gateway, signed as the gateway signs. */
async function callback(body: {
  input: string;
  isNew: boolean;
  msisdn: string;
  network?: string;
  sessionId: string;
}): Promise<Reply> {
  const raw = JSON.stringify({ network: "MTN", ...body });
  const response = await request(app)
    .post("/v1/ussd/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", signUssd(SECRET, raw))
    .send(raw)
    .expect(200);
  const reply = response.body as Reply;
  expect(reply.message.length).toBeLessThanOrEqual(USSD_MESSAGE_MAX);
  return reply;
}

/** A customer dials and types each input in turn: every screen they saw. */
async function dial(msisdn: string, inputs: string[]) {
  const sessionId = randomUUID();
  const screens = [
    await callback({ input: "*920*77#", isNew: true, msisdn, sessionId }),
  ];
  for (const input of inputs) {
    if (screens.at(-1)?.end) break;
    screens.push(await callback({ input, isNew: false, msisdn, sessionId }));
  }
  const last = screens.at(-1);
  if (!last) throw new Error("no screen");
  return { last, screens, sessionId };
}

const sessionOf = (sessionId: string) =>
  opsDb.ussdSession.findUniqueOrThrow({
    where: {
      gateway_gatewaySessionId: {
        gateway: "memory",
        gatewaySessionId: sessionId,
      },
    },
  });

async function shopCode(shop: DemoShop) {
  const business = await opsDb.business.findUniqueOrThrow({
    select: { merchantCode: true },
    where: { id: shop.businessId },
  });
  return business.merchantCode;
}

let counter = 0;
/** A sale waiting for mobile money, made at the counter: its codes and total. */
async function saleAtCounter(shop: DemoShop, pieces = 2) {
  counter++;
  const total = String(pieces * 4500);
  const record: DigitalSaleRecordWire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `U7-${String(700_000 + counter)}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [{ amount: total, id: newId(), method: "QR", reference: null }],
    total,
  };
  const created = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(record)
    .expect(201);
  const { payToken, saleCode } = created.body as {
    payToken: string;
    saleCode: string;
  };
  return { payToken, saleCode, saleId: record.saleId };
}

const attemptsOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findMany({
      include: { tender: { select: { method: true, status: true } } },
      orderBy: { initiatedAt: "asc" },
      where: { tender: { saleId } },
    }),
  );

const later = (seconds: number) => new Date(Date.now() + seconds * 1000);

describe("paying a sale code (S8)", () => {
  it("walks the menu, and charges the dialler's own number only after the session has closed", async () => {
    const shop = await createDemoShop(opsDb, { name: "Hafsa Stores" });
    const code = await shopCode(shop);
    const sale = await saleAtCounter(shop);
    const msisdn = dialler();

    const { screens, sessionId } = await dial(msisdn, [
      code,
      "1",
      sale.saleCode,
      "1",
      "1",
    ]);
    expect(screens.map((screen) => screen.message)).toEqual([
      "Welcome to Omari.\nEnter shop code:",
      "Hafsa Stores\n1 Pay a sale code\n2 Enter an amount\n0 Cancel",
      "Enter sale code:",
      "Pay GHS 90.00 to Hafsa Stores?\n1 Yes\n2 No",
      "Get offers from Hafsa Stores by SMS?\n1 Yes\n2 No",
      "Approve the MoMo prompt on your phone to pay.\nOmari never asks for your PIN here.",
    ]);
    expect(screens.map((screen) => screen.end)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);

    // Nothing is charged while the session may still be open.
    expect(await sessionOf(sessionId)).toMatchObject({
      amount: 9000n,
      optIn: true,
      saleId: sale.saleId,
      state: "CONFIRMED",
    });
    await dispatchUssdCharges(new Date());
    expect(await attemptsOf(shop, sale.saleId)).toEqual([]);

    await dispatchUssdCharges(later(10));
    const [attempt, ...others] = await attemptsOf(shop, sale.saleId);
    expect(others).toEqual([]);
    expect(attempt).toMatchObject({
      amount: 9000n,
      channel: "USSD",
      marketingOptIn: true,
      payerMsisdn: msisdn,
      payerNetwork: "MTN",
      tender: { method: "USSD", status: "PENDING" },
    });
    expect((await sessionOf(sessionId)).state).toBe("DISPATCHED");
    // Sent once, however often the worker runs.
    await dispatchUssdCharges(later(20));
    expect(await attemptsOf(shop, sale.saleId)).toHaveLength(1);

    // From here it is a payment like any other: what completes it, and
    // the tender it leaves, are tested with payments.

    // A customer the shop already knows is not asked about offers again.
    const again = await saleAtCounter(shop);
    const second = await dial(msisdn, [code, "1", again.saleCode, "1"]);
    expect(second.last).toEqual({ end: true, message: SCREEN.approve });
    expect((await sessionOf(second.sessionId)).optIn).toBe(false);
  });

  it("takes yes for offers only when the customer says yes", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await saleAtCounter(shop);
    const { last, sessionId } = await dial(dialler(), [
      await shopCode(shop),
      "1",
      sale.saleCode,
      "1",
      "9",
    ]);
    expect(last.message).toBe(SCREEN.approve);
    expect((await sessionOf(sessionId)).optIn).toBe(false);
  });

  it("leaves a sale alone when the customer says no, or a payment for it is already waiting", async () => {
    const shop = await createDemoShop(opsDb);
    const code = await shopCode(shop);
    const sale = await saleAtCounter(shop);
    const no = await dial(dialler(), [code, "1", sale.saleCode, "2"]);
    expect(no.last).toEqual({ end: true, message: SCREEN.cancelled });
    expect(await sessionOf(no.sessionId)).toMatchObject({
      endReason: "CANCELLED",
      state: "ENDED",
    });
    const left = await dial(dialler(), [code, "0"]);
    expect(left.last).toEqual({ end: true, message: SCREEN.cancelled });
    await dispatchUssdCharges(later(60));
    expect(await attemptsOf(shop, sale.saleId)).toEqual([]);

    // Someone is paying it on the page: a second dialler is not charged too.
    await request(app)
      .post(`/v1/pay/${sale.payToken}/attempts`)
      .send({
        msisdn: `024${String(randomInt(100_000)).padStart(5, "0")}07`,
        network: "MTN",
      })
      .expect(202);
    const busy = await dial(dialler(), [code, "1", sale.saleCode]);
    expect(busy.last).toEqual({ end: true, message: SCREEN.saleBusy });
    expect(await attemptsOf(shop, sale.saleId)).toHaveLength(1);
  });
});

describe("typing an amount", () => {
  it("makes a sale of that amount only on yes, and charges it once the session has closed", async () => {
    const shop = await createDemoShop(opsDb, { name: "Hafsa Stores" });
    const msisdn = dialler();
    const customerSales = () =>
      withTenant(shop.businessId, (tx) =>
        tx.sale.findMany({ where: { source: "CUSTOMER_INITIATED" } }),
      );
    const { screens, sessionId } = await dial(msisdn, [
      await shopCode(shop),
      "2",
      "0.50",
      "abc",
      "2000.01",
      "25",
    ]);
    expect(screens.slice(2).map((screen) => screen.message)).toEqual([
      "Enter amount in GHS:",
      "Amount must be between GHS 1.00 and GHS 2,000.00. Enter amount:",
      "Amount must be between GHS 1.00 and GHS 2,000.00. Enter amount:",
      "Amount must be between GHS 1.00 and GHS 2,000.00. Enter amount:",
      "Pay GHS 25.00 to Hafsa Stores?\n1 Yes\n2 No",
    ]);
    // Asked, not yet agreed: nothing exists.
    expect(await customerSales()).toEqual([]);

    const yes = async (input: string) =>
      callback({ input, isNew: false, msisdn, sessionId });
    expect((await yes("1")).message).toMatch(/^Get offers from Hafsa Stores/);
    expect(await yes("2")).toEqual({ end: true, message: SCREEN.approve });
    const [sale] = await customerSales();
    expect(sale).toMatchObject({
      branchId: shop.branchId,
      kind: "AMOUNT_ONLY",
      status: "AWAITING_PAYMENT",
      total: 2500n,
    });

    await dispatchUssdCharges(later(10));
    const [attempt] = await attemptsOf(shop, sale?.id ?? "");
    expect(attempt).toMatchObject({
      amount: 2500n,
      channel: "USSD",
      marketingOptIn: false,
      payerMsisdn: msisdn,
    });
  });

  it("asks which branch when the business has more than one", async () => {
    const shop = await createDemoShop(opsDb);
    const second = newId();
    await opsDb.branch.create({
      data: { businessId: shop.businessId, id: second, name: "Kejetia" },
    });
    const first = await opsDb.branch.findFirstOrThrow({
      where: { id: shop.branchId },
    });
    const { screens, sessionId } = await dial(dialler(), [
      await shopCode(shop),
      "2",
      "7",
      "2",
      "12.50",
      "1",
      "2",
    ]);
    const branches = `Which branch?\n1 ${first.name}\n2 Kejetia`;
    expect(screens.slice(2, 5).map((screen) => screen.message)).toEqual([
      branches,
      branches,
      "Enter amount in GHS:",
    ]);
    expect(await sessionOf(sessionId)).toMatchObject({
      amount: 1250n,
      branchId: second,
      state: "CONFIRMED",
    });
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { source: "CUSTOMER_INITIATED" } }),
    );
    expect(sale.branchId).toBe(second);
  });
});

describe("what a keypad may not be used for", () => {
  it("ends a session after three wrong shop codes, and tells a wrong code nothing", async () => {
    const shop = await createDemoShop(opsDb);
    const code = await shopCode(shop);
    // One digit off fails the check digit; the last is well formed but nobody's.
    const mistyped = `${code.slice(0, 6)}${String((Number(code[6]) + 1) % 10)}`;
    const { screens, sessionId } = await dial(dialler(), [
      mistyped,
      "12",
      "abcdefg",
      code,
    ]);
    expect(screens.slice(1).map((screen) => screen.message)).toEqual([
      SCREEN.wrongShop,
      SCREEN.wrongShop,
      SCREEN.wrongShopEnd,
    ]);
    expect(screens.at(-1)?.end).toBe(true);
    expect(await sessionOf(sessionId)).toMatchObject({
      businessId: null,
      endReason: "WRONG_CODES",
      wrongCodes: 3,
    });
  });

  it("ends a session after five wrong sale codes, and bars a number that keeps guessing (S8)", async () => {
    const shop = await createDemoShop(opsDb);
    const code = await shopCode(shop);
    const sale = await saleAtCounter(shop);
    const msisdn = dialler();
    const guesses = await dial(msisdn, [
      code,
      "1",
      "000000",
      "12345",
      "999999",
      "abcdef",
      "111111",
      sale.saleCode,
    ]);
    expect(guesses.screens.slice(3).map((screen) => screen.message)).toEqual([
      SCREEN.wrongSale,
      SCREEN.wrongSale,
      SCREEN.wrongSale,
      SCREEN.wrongSale,
      SCREEN.wrongSaleEnd,
    ]);
    expect(await sessionOf(guesses.sessionId)).toMatchObject({
      endReason: "WRONG_CODES",
      saleId: null,
      wrongCodes: 5,
    });

    // A sixth wrong code in the hour, then the number is refused at the door.
    await dial(msisdn, ["1234567"]);
    const barred = await dial(msisdn, [code]);
    expect(barred.screens).toEqual([
      { end: true, message: SCREEN.tooManyWrong },
    ]);
    // Another number is not held to this one's guesses.
    expect((await dial(dialler(), [code])).last.end).toBe(false);
  });

  it("takes nothing for a shop that is suspended or has no wallet in use", async () => {
    const shop = await createDemoShop(opsDb);
    const code = await shopCode(shop);
    await opsDb.business.update({
      data: { status: "SUSPENDED" },
      where: { id: shop.businessId },
    });
    const { last, sessionId } = await dial(dialler(), [code, "2"]);
    expect(last).toEqual({ end: true, message: SCREEN.cannotPay });
    expect((await sessionOf(sessionId)).endReason).toBe("SHOP_NOT_PAYABLE");
  });

  it("takes nothing while mobile money is paused across Omari", async () => {
    const shop = await createDemoShop(opsDb);
    const code = await shopCode(shop);
    paused.now = true;
    const during = await dial(dialler(), [code, "2"]).finally(() => {
      paused.now = false;
    });
    expect(during.last).toEqual({ end: true, message: SCREEN.cannotPay });
    expect((await sessionOf(during.sessionId)).endReason).toBe(
      "SHOP_NOT_PAYABLE",
    );
    // Thrown back, the same dial goes through.
    expect((await dial(dialler(), [code])).last.end).toBe(false);
  });

  it("promises no prompt to a number that has had too many, and makes no sale for it", async () => {
    const shop = await createDemoShop(opsDb);
    const code = await shopCode(shop);
    const msisdn = dialler();
    // The first is new to the shop and is asked about offers; later ones are not.
    for (const inputs of [
      [code, "2", "5", "1", "2"],
      [code, "2", "5", "1"],
      [code, "2", "5", "1"],
    ]) {
      expect((await dial(msisdn, inputs)).last.message).toBe(SCREEN.approve);
      await dispatchUssdCharges(later(10));
    }
    const fourth = await dial(msisdn, [code, "2", "5", "1"]);
    expect(fourth.last).toEqual({ end: true, message: SCREEN.limited });
    expect(await sessionOf(fourth.sessionId)).toMatchObject({
      endReason: "PAYMENT_RATE_LIMITED",
      saleId: null,
    });
    const made = await withTenant(shop.businessId, (tx) =>
      tx.sale.count({ where: { source: "CUSTOMER_INITIATED" } }),
    );
    expect(made).toBe(3);
  });

  it("answers only the gateway's own callbacks, in a session that number began", async () => {
    const msisdn = dialler();
    const sessionId = randomUUID();
    const raw = JSON.stringify({
      input: "",
      isNew: true,
      msisdn,
      network: "MTN",
      sessionId,
    });
    const send = (path: string, signature: string) =>
      request(app)
        .post(path)
        .set("Content-Type", "application/json")
        .set("X-Omari-Signature", signature)
        .send(raw);
    await send(
      "/v1/ussd/memory",
      signUssd("not-the-secret-at-all", raw),
    ).expect(401);
    await send("/v1/ussd/memory", "").expect(401);
    await send("/v1/ussd/hubtel", signUssd(SECRET, raw)).expect(401);
    expect(
      await opsDb.ussdSession.count({ where: { gatewaySessionId: sessionId } }),
    ).toBe(0);

    // A session this API never saw begin, one that is over, and one
    // continued from another number: each is simply over.
    const lost = await callback({
      input: "1",
      isNew: false,
      msisdn,
      sessionId: randomUUID(),
    });
    expect(lost).toEqual({ end: true, message: SCREEN.ended });
    const shop = await createDemoShop(opsDb);
    const done = await dial(msisdn, [await shopCode(shop), "0"]);
    expect(
      await callback({
        input: "1",
        isNew: false,
        msisdn,
        sessionId: done.sessionId,
      }),
    ).toEqual({ end: true, message: SCREEN.ended });
    const open = await dial(msisdn, []);
    expect(
      await callback({
        input: await shopCode(shop),
        isNew: false,
        msisdn: dialler(),
        sessionId: open.sessionId,
      }),
    ).toEqual({ end: true, message: SCREEN.ended });
    // The first callback sent twice is the same dial.
    expect(
      await callback({
        input: "",
        isNew: true,
        msisdn,
        sessionId: open.sessionId,
      }),
    ).toEqual({ end: false, message: SCREEN.welcome });
  });
});

describe("a session's row", () => {
  it("is out of reach of anything working inside a business", async () => {
    const shop = await createDemoShop(opsDb);
    const { sessionId } = await dial(dialler(), [await shopCode(shop), "2"]);
    expect((await sessionOf(sessionId)).businessId).toBe(shop.businessId);
    // Not even the business it names: who dialled is the platform's to know.
    await expect(
      withTenant(shop.businessId, (tx) => tx.ussdSession.findMany()),
    ).rejects.toThrow();
  });
});

describe("a tender's method", () => {
  it("follows the channel only while it waits for mobile money", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await saleAtCounter(shop);
    const tender = await withTenant(shop.businessId, (tx) =>
      tx.saleTender.findFirstOrThrow({ where: { saleId: sale.saleId } }),
    );
    const set = (method: "CASH" | "QR" | "USSD") =>
      withTenant(shop.businessId, (tx) =>
        tx.saleTender.update({
          data: { method },
          where: {
            businessId_id: { businessId: shop.businessId, id: tender.id },
          },
        }),
      );
    await set("USSD");
    await set("QR");
    await expect(set("CASH")).rejects.toThrow();
  });
});
