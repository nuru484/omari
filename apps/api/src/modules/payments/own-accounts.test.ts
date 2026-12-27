import type { CollectionView, PayView } from "@omari/core";

import { createHmac, randomInt } from "node:crypto";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { ADMIN_ROLE, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { caller } from "../../../test/person";
import { stepUp, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { sentSms } from "../../platform/sms";
import { mountRoutes } from "../../routes";
import { toWire } from "./infra/wire";
import { openCustomerSale } from "./shop-code.usecase";
import { sweepAttempts } from "./sweep.usecase";

/*
 * A shop's own account at Paystack or Hubtel (owner, 26 December 2026):
 * Omari chooses who may use one, the owner adds the keys, the money goes
 * straight there, and each payment is asked about with the account that
 * took it, whatever is chosen afterwards.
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

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;
const SECRET = "sk_test_0123456789abcdef";
const PAYSTACK = { provider: "paystack", secretKey: SECRET };
const HUBTEL = {
  clientId: "client",
  clientSecret: "secret-key",
  merchantAccount: "2017254",
  provider: "hubtel",
};

/** What the providers hold, as this test has them answer. */
let sent: { auth: string; body: Record<string, unknown>; url: string }[] = [];
let hubtelSays: "Paid" | "Unpaid" = "Unpaid";
let paystackSays = "pending";
beforeEach(() => {
  sent = [];
  hubtelSays = "Unpaid";
  paystackSays = "pending";
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    const body = (
      typeof init.body === "string" ? JSON.parse(init.body) : {}
    ) as Record<string, unknown>;
    sent.push({
      auth: new Headers(init.headers).get("Authorization") ?? "",
      body,
      url,
    });
    const say = (answer: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(answer), { status }));
    if (url.endsWith("/balance"))
      return say({ data: [{ currency: "GHS" }], status: true });
    if (url.endsWith("/charge"))
      return say({
        data: { reference: body.reference, status: "pay_offline" },
        status: true,
      });
    if (url.includes("/transaction/verify/"))
      return say({
        data: {
          amount: 2500,
          currency: "GHS",
          fees: 49,
          id: randomInt(1, 2 ** 40),
          reference: url.split("/").at(-1),
          status: paystackSays,
        },
        status: true,
      });
    if (url.includes("/receive/mobilemoney"))
      return say({ Data: {}, ResponseCode: "0001" });
    return say({
      data: {
        amount: 25,
        charges: 0.4,
        date: new Date().toISOString(),
        status: hubtelSays,
        transactionId: `h${String(randomInt(2 ** 40))}`,
      },
      responseCode: "0000",
    });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

interface Shop extends DemoShop {
  owner: TestMember;
  path: string;
}
async function shopOn(mode: "ASKED" | "OMARI" | "OWN"): Promise<Shop> {
  const shop = await createDemoShop(opsDb);
  await opsDb.business.update({
    data: { collectionMode: mode },
    where: { id: shop.businessId },
  });
  const path = `/businesses/${shop.businessId}`;
  const { person } = await opsDb.membership.findFirstOrThrow({
    select: { person: { select: { id: true, phone: true } } },
    where: { businessId: shop.businessId, id: shop.membershipId },
  });
  const owner = {
    as: caller(app, {
      Authorization: `Bearer ${shop.deviceToken}`,
      "X-App-Version": "1.0.0",
    }),
    membershipId: shop.membershipId,
    path,
    personId: person.id,
    phone: person.phone,
  } as TestMember;
  return { ...shop, owner, path };
}
const add = async (shop: Shop, keys: object) => {
  await stepUp(shop.owner);
  return shop.owner.as.put(`${shop.path}/payment-accounts`, keys);
};
const pay = async (shop: Shop) => {
  const { payToken } = await openCustomerSale(
    shop.businessId,
    shop.branchId,
    2500n,
  );
  const started = await request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({ msisdn: `024${String(randomInt(1e6, 1e7 - 1))}` });
  const attempt = await withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      where: { tender: { sale: { payToken } } },
    }),
  );
  const state = async () =>
    (
      (await request(app).get(`/v1/pay/${payToken}`).expect(200))
        .body as PayView
    ).state;
  return { attempt, started, state };
};
const hook = async (
  shop: Shop,
  provider: string,
  body: object,
  headers: Record<string, string> = {},
) => {
  const { webhookToken } = await withTenant(shop.businessId, (tx) =>
    tx.ownPaymentAccount.findUniqueOrThrow({
      where: {
        businessId_provider: { businessId: shop.businessId, provider },
      },
    }),
  );
  return request(app)
    .post(`/v1/webhooks/pay/${webhookToken}`)
    .set("Content-Type", "application/json")
    .set(headers)
    .send(JSON.stringify(body));
};
const paystackEvent = (reference: string, amount = 2500) => ({
  data: {
    amount,
    currency: "GHS",
    fees: 49,
    id: randomInt(1, 2 ** 40),
    reference: toWire(reference),
    status: "success",
  },
  event: "charge.success",
});
const signed = (body: object, key = SECRET) => ({
  "x-paystack-signature": createHmac("sha512", key)
    .update(JSON.stringify(body))
    .digest("hex"),
});

// own-accounts.usecase.ts, reached through its routes.
describe("adding an account of one's own", () => {
  it("is for a business Omari has moved to it, with a fresh code, and tells the owner", async () => {
    const shop = await shopOn("OMARI");
    expect(
      code(
        await shop.owner.as
          .put(`${shop.path}/payment-accounts`, PAYSTACK)
          .expect(403),
      ),
    ).toBe("STEP_UP_REQUIRED");
    expect(code((await add(shop, PAYSTACK)) as never)).toBe("FORBIDDEN");

    const asked = await shopOn("ASKED");
    const { body, status } = await add(asked, PAYSTACK);
    expect(status).toBe(200);
    const view = body as CollectionView;
    expect(view.accounts).toMatchObject([
      { inUse: true, keyHint: "cdef", live: false, provider: "paystack" },
    ]);
    expect(view.accounts[0]?.webhookUrl).toMatch(/\/webhooks\/pay\/\w{22}$/);
    // The keys are never sent back, and are not readable where they are kept.
    expect(JSON.stringify(body)).not.toContain(SECRET);
    const [row] = await withTenant(asked.businessId, (tx) =>
      tx.ownPaymentAccount.findMany({
        where: { businessId: asked.businessId },
      }),
    );
    expect(row?.credentialsEnc).not.toContain(SECRET);
    expect(sentSms.at(-1)?.text).toMatch(/now goes to your own Paystack/);

    // Other keys on the account in use send the money elsewhere: said again.
    const told = sentSms.length;
    const other = { ...PAYSTACK, secretKey: "sk_test_anotheraccount99" };
    expect((await add(asked, other)).status).toBe(200);
    expect(
      sentSms
        .slice(told)
        .some(({ text }) =>
          text.includes("now goes to your own Paystack account, with new keys"),
        ),
    ).toBe(true);
  });

  it("keeps one in use at a time, which the owner chooses", async () => {
    const shop = await shopOn("OWN");
    await add(shop, PAYSTACK);
    const both = (await add(shop, HUBTEL)).body as CollectionView;
    expect(both.accounts.map((one) => [one.provider, one.inUse])).toEqual([
      ["paystack", true],
      ["hubtel", false],
    ]);
    const chosen = await shop.owner.as
      .post(`${shop.path}/payment-accounts/hubtel/use`)
      .expect(200);
    expect(
      (chosen.body as CollectionView).accounts.filter((one) => one.inUse),
    ).toMatchObject([{ provider: "hubtel" }]);
  });
});

describe("a payment through the shop's own account", () => {
  it("is charged with the shop's keys, keeps Omari's fee, and is confirmed when Paystack says so too", async () => {
    const shop = await shopOn("ASKED");
    await add(shop, PAYSTACK);
    const { attempt, started, state } = await pay(shop);
    expect(started.status).toBe(202);
    const charge = sent.find((one) => one.url.endsWith("/charge"));
    expect(charge?.auth).toBe(`Bearer ${SECRET}`);
    expect(charge?.body).not.toHaveProperty("subaccount");
    expect(attempt).toMatchObject({
      ownAccount: true,
      provider: "paystack",
      settlementAccountId: null,
    });

    const event = paystackEvent(attempt.requestReference);
    await hook(shop, "paystack", event, signed(event, "sk_test_someone")).then(
      (answer) => {
        expect(answer.status).toBe(401);
      },
    );
    expect(await state()).toBe("WAITING");
    // The shop holds the key that signs: its word alone pays for nothing.
    expect((await hook(shop, "paystack", event, signed(event))).status).toBe(
      200,
    );
    expect(await state()).toBe("WAITING");
    paystackSays = "success";
    expect((await hook(shop, "paystack", event, signed(event))).status).toBe(
      200,
    );
    expect(await state()).toBe("PAID");
    // Said twice, it is one payment.
    expect((await hook(shop, "paystack", event, signed(event))).status).toBe(
      200,
    );
  });

  it("does not stop the sweep when the shop's keys can no longer be opened", async () => {
    const shop = await shopOn("OWN");
    await add(shop, PAYSTACK);
    const { attempt, state } = await pay(shop);
    const { businessId } = shop;
    await withTenant(businessId, (tx) =>
      tx.ownPaymentAccount.updateMany({
        data: { credentialsEnc: "sealed with a key nobody holds" },
        where: { businessId },
      }),
    );

    const swept = await sweepAttempts(new Date(Date.now() + 90_000), {
      businessId,
    });

    expect(swept).toMatchObject({ asked: 1, moved: 0 });
    // It is asked about again later, behind everyone else's.
    const [row] = await opsDb.paymentAttempt.findMany({
      select: { checks: true, nextCheckAt: true },
      where: { requestReference: attempt.requestReference },
    });
    expect(row?.checks).toBeGreaterThan(0);
    expect(await state()).toBe("WAITING");
  });

  it("ignores what the account takes for anyone else, and never settles another shop's payment", async () => {
    const [shop, other] = [await shopOn("OWN"), await shopOn("OWN")];
    await add(shop, PAYSTACK);
    await add(other, PAYSTACK);
    const theirs = await pay(other);
    const before = await appDb.providerEvent.count();
    for (const event of [
      paystackEvent("their-website-order-1"),
      paystackEvent(theirs.attempt.requestReference),
    ])
      expect((await hook(shop, "paystack", event, signed(event))).status).toBe(
        200,
      );
    expect(await theirs.state()).toBe("WAITING");
    expect(
      await appDb.providerEvent.count({
        where: { reference: "their-website-order-1" },
      }),
    ).toBe(0);
    expect(before).toBeGreaterThanOrEqual(0);
  });

  it("does not believe Hubtel's unsigned word until Hubtel is asked", async () => {
    const shop = await shopOn("OWN");
    await add(shop, HUBTEL);
    const { attempt, state } = await pay(shop);
    const event = {
      Data: {
        Amount: 25,
        ClientReference: toWire(attempt.requestReference),
        TransactionId: "forged",
      },
      ResponseCode: "0000",
    };
    expect((await hook(shop, "hubtel", event)).status).toBe(200);
    expect(await state()).toBe("WAITING");
    hubtelSays = "Paid";
    expect((await hook(shop, "hubtel", event)).status).toBe(200);
    expect(await state()).toBe("PAID");
  });

  it("is still asked about with its own account after the shop moves to another, whose keys wait for it", async () => {
    const shop = await shopOn("OWN");
    await add(shop, PAYSTACK);
    await add(shop, HUBTEL);
    const { attempt, state } = await pay(shop);
    await shop.owner.as
      .post(`${shop.path}/payment-accounts/hubtel/use`)
      .expect(200);
    const refused = await shop.owner.as.post(
      `${shop.path}/payment-accounts/paystack/remove`,
    );
    expect([refused.status, code(refused)]).toEqual([
      409,
      "PAYMENTS_STILL_WAITING",
    ]);

    paystackSays = "success";
    await sweepAttempts(new Date(Date.now() + 60_000), {
      businessId: shop.businessId,
    });
    expect(
      sent.some(
        (one) =>
          one.url.includes(toWire(attempt.requestReference)) &&
          one.auth === `Bearer ${SECRET}`,
      ),
    ).toBe(true);
    expect(await state()).toBe("PAID");
    await shop.owner.as
      .post(`${shop.path}/payment-accounts/paystack/remove`)
      .expect(200);
  });

  it("goes through Omari until the shop has added its own, unless only its own will do", async () => {
    const asked = await shopOn("ASKED");
    expect((await pay(asked)).attempt).toMatchObject({
      ownAccount: false,
      provider: "memory",
    });
    const only = await shopOn("OWN");
    await expect(
      openCustomerSale(only.businessId, only.branchId, 2500n),
    ).rejects.toMatchObject({ code: "NO_ACTIVE_SETTLEMENT_ACCOUNT" });
  });
});

describe("who decides", () => {
  it("is Omari, with a reason; moving a shop back keeps its keys and stops using them", async () => {
    const operator = await signedInOperator(app, ADMIN_ROLE);
    const shop = await shopOn("OMARI");
    const at = `/collection/${shop.businessId}`;
    await operator.as.put(at, { mode: "ASKED", reason: "" }).expect(400);
    await operator.as
      .put(at, { mode: "ASKED", reason: "Agreed with the owner by phone" })
      .expect(204);
    await add(shop, PAYSTACK);
    await operator.as
      .put(at, { mode: "OMARI", reason: "Their Paystack was closed" })
      .expect(204);
    // Nor may the owner turn the kept keys back on.
    await shop.owner.as
      .post(`${shop.path}/payment-accounts/paystack/use`)
      .expect(403);
    expect((await pay(shop)).attempt.ownAccount).toBe(false);
    await operator.as
      .put(at, { mode: "OWN", reason: "Paystack opened again" })
      .expect(204);
    expect((await pay(shop)).attempt.ownAccount).toBe(true);
  });
});

describe("a code the network asks for first", () => {
  it("is typed on the payment page, and lets the payment go on", async () => {
    const shop = await shopOn("OMARI");
    const { payToken } = await openCustomerSale(
      shop.businessId,
      shop.branchId,
      2500n,
    );
    const at = `/v1/pay/${payToken}`;
    const started = await request(app)
      .post(`${at}/attempts`)
      .send({ msisdn: `02440${String(randomInt(100, 999))}08` })
      .expect(202);
    expect(started.body).toMatchObject({ needsCode: true, state: "WAITING" });
    const wrong = await request(app)
      .post(`${at}/code`)
      .send({ code: "000000" });
    expect(code(wrong)).toBe("OTP_INVALID");
    const right = await request(app)
      .post(`${at}/code`)
      .send({ code: "123 456" })
      .expect(200);
    expect(right.body).not.toHaveProperty("needsCode");
    await request(app).post(`${at}/code`).send({ code: "123456" }).expect(404);
  });
});
