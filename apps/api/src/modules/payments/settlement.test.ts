import {
  type DigitalSaleWire,
  newId,
  type WalletCaseView,
  type WalletQueueRow,
  type WalletView,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import {
  caller,
  lastCode,
  newPhone,
  type TestPerson,
} from "../../../test/person";
import { stepUp } from "../../../test/shop";
import { createApp } from "../../app";
import {
  createDemoShop,
  type DemoShop,
  freeMerchantCode,
} from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { sentSms } from "../../platform/sms";
import { mountRoutes } from "../../routes";
import { approveApplication } from "../verification";
import { recordSettlement, signedEvent } from "./infra/memory-provider";
import { reconcile } from "./reconcile.usecase";
import { activateDue, retireFinished } from "./settlement.usecase";

/*
 * Settlement accounts (design 7.12, build plan 4.1): a wallet and its payee
 * are never edited, a change goes through a code, a name check, a person
 * at Omari and a wait, and it never redirects a payment already started
 * (INV-8, scenario S13).
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
const HOUR = 3_600_000;

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

/** A shop taking mobile money, with its owner able to act on the web. */
async function shopWithWallet() {
  const shop = await createDemoShop(opsDb);
  const person = await appDb.person.findUniqueOrThrow({
    where: { id: shop.personId },
  });
  const owner = {
    as: caller(app, { Authorization: `Bearer ${shop.deviceToken}` }),
    personId: shop.personId,
    phone: person.phone,
  } as TestPerson;
  const first = await opsDb.settlementAccount.findFirstOrThrow({
    where: { businessId: shop.businessId },
  });
  return { first, owner, path: `/businesses/${shop.businessId}/wallet`, shop };
}
type Shop = Awaited<ReturnType<typeof shopWithWallet>>;

const wallet = async (at: Shop) =>
  (await at.owner.as.get(at.path).expect(200)).body as WalletView;

/** Asks for a change to a new wallet and confirms the code texted to it. */
async function askFor(at: Shop, msisdn = newPhone()) {
  await stepUp(at.owner);
  await at.owner.as
    .post(`${at.path}/change`, { msisdn, network: "TELECEL" })
    .expect(202);
  const view = (
    await at.owner.as
      .post(`${at.path}/change/confirm`, { code: lastCode(msisdn) })
      .expect(200)
  ).body as WalletView;
  return { accountId: view.pending?.id ?? "", msisdn, view };
}

const accounts = (shop: DemoShop) =>
  opsDb.settlementAccount.findMany({
    orderBy: { createdAt: "asc" },
    where: { businessId: shop.businessId },
  });

let counter = 0;
/** A digital sale with a payment started on it; returns the attempt. */
async function startedPayment(shop: DemoShop) {
  counter++;
  const sale: DigitalSaleWire = {
    lines: [
      {
        id: newId(),
        lineTotal: "4500",
        name: "Milo 400g",
        quantity: "1000",
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    number: `K7-${String(700_000 + counter)}`,
    saleId: newId(),
    tenders: [{ amount: "4500", id: newId(), method: "QR" }],
    total: "4500",
  };
  const created = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(sale);
  if (created.status !== 201) return { created };
  const { payToken } = created.body as { payToken: string };
  await request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({ msisdn: "0241234567", network: "MTN" })
    .expect(202);
  const attempt = await withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      where: { tender: { saleId: sale.saleId } },
    }),
  );
  return { attempt, created };
}

const confirm = (attempt: { amount: bigint; requestReference: string }) => {
  const event = signedEvent(SECRET, {
    amount: attempt.amount,
    kind: "charge.success",
    reference: attempt.requestReference,
  });
  return request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);
};

describe("the first wallet of a business", () => {
  /** A business under review, with the wallet it applied with confirmed. */
  async function underReview(msisdn: string) {
    const businessId = newId();
    await opsDb.$transaction([
      opsDb.business.create({
        data: {
          id: businessId,
          merchantCode: await freeMerchantCode(opsDb),
          name: "Adwoa's Provisions",
          status: "IN_REVIEW",
          verificationDueAt: new Date(),
        },
      }),
      opsDb.verificationCase.create({
        data: {
          businessId,
          walletMsisdn: msisdn,
          walletNetwork: "MTN",
          walletVerifiedAt: new Date(),
        },
      }),
    ]);
    return businessId;
  }

  it("is the one it applied with, started as soon as it is approved, with its own payee", async () => {
    const msisdn = newPhone().replace(/\d\d$/, "55");
    const businessId = await underReview(msisdn);
    await approveApplication({ operatorId: null }, businessId);

    const [account, ...others] = await opsDb.settlementAccount.findMany({
      include: { checks: true },
      where: { businessId },
    });
    expect(others).toEqual([]);
    expect(account).toMatchObject({
      msisdn,
      network: "MTN",
      provider: "memory",
      requestedBy: null,
      status: "ACTIVE",
    });
    expect(account?.providerPayeeCode).toMatch(/^mem_payee_[0-9a-f]{32}$/);
    expect(account?.checks).toMatchObject([{ kind: "OTP", passed: true }]);
  });

  it("waits when the provider does not answer, and the business takes no mobile money until it does", async () => {
    // A wallet ending 03: the memory provider times out.
    const businessId = await underReview(newPhone().replace(/\d\d$/, "03"));
    await approveApplication({ operatorId: null }, businessId);
    expect(
      await opsDb.business.findUniqueOrThrow({ where: { id: businessId } }),
    ).toMatchObject({ status: "APPROVED" });
    expect(await activateDue(new Date(), { businessId })).toEqual({
      activated: 0,
      failed: 1,
    });
    expect(
      await opsDb.settlementAccount.findMany({ where: { businessId } }),
    ).toMatchObject([{ providerPayeeCode: null, status: "COOLING" }]);
  });

  it("is needed before a digital sale: without one there is nowhere for the money to go", async () => {
    const shop = await createDemoShop(opsDb);
    // The wallet in use stops taking payments, and nothing replaced it.
    await opsDb.settlementAccount.updateMany({
      data: { status: "RETIRING" },
      where: { businessId: shop.businessId },
    });
    const { created } = await startedPayment(shop);
    expect(created.status).toBe(409);
    expect(code(created)).toBe("NO_ACTIVE_SETTLEMENT_ACCOUNT");
  });
});

describe("changing the payout wallet (S13)", () => {
  it("takes a fresh code, the new wallet's code, a person at Omari and a wait, and never redirects a payment already started", async () => {
    const at = await shopWithWallet();
    const { first, owner, path, shop } = at;
    const operator = await signedInOperator(app);
    expect(await wallet(at)).toMatchObject({
      active: { network: "MTN", status: "ACTIVE" },
      pending: null,
    });
    // The owner's own view never shows a whole number.
    expect((await wallet(at)).active?.wallet).toMatch(/^0\d\d \*\*\* \d{4}$/);

    // Without a fresh code to the owner's own number, nothing starts.
    const next = newPhone();
    expect(
      code(
        await owner.as
          .post(`${path}/change`, { msisdn: next, network: "TELECEL" })
          .expect(403),
      ),
    ).toBe("STEP_UP_REQUIRED");
    await stepUp(owner);
    await owner.as
      .post(`${path}/change`, { msisdn: next, network: "TELECEL" })
      .expect(202);
    expect(sentSms.find((sms) => sms.to === next)?.text).toContain(
      "payout wallet for Adwoa's Provisions",
    );

    // A wrong code changes nothing; the right one sends it to be reviewed.
    expect(
      code(
        await owner.as
          .post(`${path}/change/confirm`, { code: "000000" })
          .expect(422),
      ),
    ).toBe("OTP_INVALID");
    expect((await wallet(at)).pending?.status).toBe("PENDING_CODE");
    const confirmed = (
      await owner.as
        .post(`${path}/change/confirm`, { code: lastCode(next) })
        .expect(200)
    ).body as WalletView;
    expect(confirmed.pending).toMatchObject({
      accountName: `MEMORY WALLET ${next.slice(-4)}`,
      network: "TELECEL",
      status: "PENDING_REVIEW",
    });
    const accountId = confirmed.pending?.id ?? "";
    // One change at a time.
    await stepUp(owner);
    expect(
      code(
        await owner.as
          .post(`${path}/change`, { msisdn: newPhone(), network: "MTN" })
          .expect(409),
      ),
    ).toBe("CONFLICT");

    // Omari's queue shows it, and the case shows both wallets in full.
    // The queue is every business's, and this database is never emptied:
    // it is followed page by page until this change turns up.
    let page = "";
    let queued: undefined | WalletQueueRow;
    for (let pages = 0; pages < 200 && !queued; pages++) {
      const { next, queue } = (
        await operator.as.get(`/wallets${page}`).expect(200)
      ).body as { next: null | WalletQueueRow; queue: WalletQueueRow[] };
      queued = queue.find((row) => row.accountId === accountId);
      if (!next) break;
      page = `?afterAccount=${next.accountId}&afterTime=${encodeURIComponent(next.since)}`;
    }
    expect(queued).toMatchObject({
      businessId: shop.businessId,
      businessName: "Adwoa's Provisions",
      network: "TELECEL",
    });
    expect(queued?.wallet).toMatch(/^0\d\d \*\*\* \d{4}$/);
    const opened = (
      await operator.as
        .get(`/wallets/${shop.businessId}/${accountId}`)
        .expect(200)
    ).body as WalletCaseView;
    expect(opened).toMatchObject({
      accountName: `MEMORY WALLET ${next.slice(-4)}`,
      businessName: "Adwoa's Provisions",
      current: { msisdn: first.msisdn, network: "MTN" },
      history: { accounts: 1, recentChanges: 1 },
      msisdn: next,
      ownerPhone: owner.phone,
      status: "PENDING_REVIEW",
    });
    expect(opened.checks.map((check) => [check.kind, check.passed])).toEqual([
      ["OTP", true],
      ["NAME_CHECK", true],
    ]);

    // Approved: it waits a day, and the owner and the old wallet are told.
    const before = Date.now();
    await operator.as
      .post(`/wallets/${shop.businessId}/${accountId}/decision`, {
        approve: true,
        reason: null,
      })
      .expect(204);
    const cooling = (await wallet(at)).pending;
    expect(cooling?.status).toBe("COOLING");
    const starts = new Date(cooling?.activatesAt ?? 0).getTime();
    expect(starts).toBeGreaterThanOrEqual(before + 24 * HOUR);
    expect(starts).toBeLessThan(Date.now() + 24 * HOUR + 60_000);
    for (const to of [owner.phone, first.msisdn])
      expect(sentSms.filter((sms) => sms.to === to).at(-1)?.text).toContain(
        "will change to",
      );
    // Decided once.
    expect(
      code(
        await operator.as
          .post(`/wallets/${shop.businessId}/${accountId}/decision`, {
            approve: false,
            reason: "Changed my mind",
          })
          .expect(409),
      ),
    ).toBe("CONFLICT");

    // Until the wait is over, payments still go to the old wallet.
    expect(await activateDue(new Date(), shop)).toEqual({
      activated: 0,
      failed: 0,
    });
    const early = await startedPayment(shop);
    expect(early.attempt).toMatchObject({
      providerPayeeCode: first.providerPayeeCode,
      settlementAccountId: first.id,
    });

    // The wait over, the new wallet starts with a payee of its own.
    const later = new Date(Date.now() + 25 * HOUR);
    expect(await activateDue(later, shop)).toEqual({ activated: 1, failed: 0 });
    const [old, fresh] = await accounts(shop);
    expect(old).toMatchObject({
      id: first.id,
      msisdn: first.msisdn,
      providerPayeeCode: first.providerPayeeCode,
      status: "RETIRING",
    });
    expect(fresh).toMatchObject({
      id: accountId,
      msisdn: next,
      status: "ACTIVE",
    });
    expect(fresh?.providerPayeeCode).toMatch(/^mem_payee_/);
    expect(fresh?.providerPayeeCode).not.toBe(first.providerPayeeCode);
    for (const to of [owner.phone, first.msisdn, next])
      expect(sentSms.filter((sms) => sms.to === to).at(-1)?.text).toContain(
        "now go to the wallet",
      );
    // A second round changes nothing: none is started twice.
    expect(await activateDue(later, shop)).toEqual({ activated: 0, failed: 0 });

    // New payments go to the new wallet. The one started before keeps the
    // old one, through its confirmation and after.
    const late = await startedPayment(shop);
    expect(late.attempt).toMatchObject({
      providerPayeeCode: fresh?.providerPayeeCode,
      settlementAccountId: accountId,
    });
    // The old wallet is not retired while a payment is still on its way.
    expect(await retireFinished(later, shop)).toBe(0);
    if (!early.attempt) throw new Error("no early attempt");
    await confirm(early.attempt);
    const settled = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({ where: { id: early.attempt.id } }),
    );
    expect(settled).toMatchObject({
      providerPayeeCode: first.providerPayeeCode,
      settlementAccountId: first.id,
      status: "SUCCEEDED",
    });
    // Paid, and the provider still holds the money for the old wallet: the
    // payee stays until it has paid out.
    expect(await retireFinished(later, shop)).toBe(0);
    recordSettlement({
      amountMinor: settled.netAmount ?? settled.amount,
      payeeCode: first.providerPayeeCode ?? "",
      references: [settled.requestReference],
    });
    await reconcile({ only: shop, trigger: "SCHEDULED" });
    expect(await retireFinished(later, shop)).toBe(1);
    expect((await accounts(shop)).map((row) => row.status)).toEqual([
      "RETIRED",
      "ACTIVE",
    ]);

    const trail = await opsDb.auditEvent.findMany({
      orderBy: { id: "asc" },
      select: { action: true },
      where: {
        action: { startsWith: "wallet." },
        businessId: shop.businessId,
      },
    });
    expect(trail.map((entry) => entry.action)).toEqual([
      "wallet.change_requested",
      "wallet.change_code_confirmed",
      "wallet.case_read",
      "wallet.change_approved",
    ]);
  });

  it("ends with the reason when Omari does not accept it, and the owner may ask again", async () => {
    const at = await shopWithWallet();
    const operator = await signedInOperator(app);
    const asked = await askFor(at);
    const decide = (body: object) =>
      operator.as.post(
        `/wallets/${at.shop.businessId}/${asked.accountId}/decision`,
        body,
      );
    expect(
      code(await decide({ approve: false, reason: null }).expect(400)),
    ).toBe("VALIDATION_FAILED");
    await decide({
      approve: false,
      reason: " The name on the wallet is not  the owner's ",
    }).expect(204);
    expect(await wallet(at)).toMatchObject({
      active: { status: "ACTIVE" },
      last: {
        reviewNote: "The name on the wallet is not the owner's",
        status: "REJECTED",
      },
      pending: null,
    });
    // Nothing starts, however long anyone waits.
    expect(
      await activateDue(new Date(Date.now() + 100 * HOUR), at.shop),
    ).toEqual({ activated: 0, failed: 0 });
    // Another may be asked for.
    const again = await askFor(at);
    expect(again.view.pending?.status).toBe("PENDING_REVIEW");
    expect(again.view.last).toBeNull();
  });

  it("can be given up by the owner any time before it starts", async () => {
    const at = await shopWithWallet();
    const operator = await signedInOperator(app);
    const asked = await askFor(at);
    await operator.as
      .post(`/wallets/${at.shop.businessId}/${asked.accountId}/decision`, {
        approve: true,
        reason: null,
      })
      .expect(204);
    const view = (
      await at.owner.as.post(`${at.path}/change/cancel`).expect(200)
    ).body as WalletView;
    expect(view).toMatchObject({ active: { status: "ACTIVE" }, pending: null });
    expect(
      await activateDue(new Date(Date.now() + 100 * HOUR), at.shop),
    ).toEqual({ activated: 0, failed: 0 });
    expect((await accounts(at.shop)).map((row) => row.status)).toEqual([
      "ACTIVE",
      "CANCELLED",
    ]);
    expect(code(await at.owner.as.post(`${at.path}/change/cancel`))).toBe(
      "NOT_FOUND",
    );
  });

  it("records what the network said of the wallet's name, including nothing", async () => {
    const operator = await signedInOperator(app);
    const checkOf = async (ending: string) => {
      const at = await shopWithWallet();
      const asked = await askFor(at, newPhone().replace(/\d\d$/, ending));
      const opened = (
        await operator.as
          .get(`/wallets/${at.shop.businessId}/${asked.accountId}`)
          .expect(200)
      ).body as WalletCaseView;
      return opened.checks.find((check) => check.kind === "NAME_CHECK");
    };
    expect(await checkOf("04")).toMatchObject({
      detail: "The network gave no name for this wallet.",
      passed: false,
    });
    // The provider did not answer: the change still goes to a person.
    expect(await checkOf("03")).toMatchObject({
      detail: "The provider could not be asked for the wallet's name.",
      passed: false,
    });
  });
});

describe("who may see and change a wallet", () => {
  it("is the owner alone among members, and operators who review wallets", async () => {
    const at = await shopWithWallet();
    const other = await shopWithWallet();
    const asked = await askFor(at);
    // Another business's owner: this business is not there for them.
    await other.owner.as.get(at.path).expect(404);
    await stepUp(other.owner);
    await other.owner.as
      .post(`${at.path}/change`, { msisdn: newPhone(), network: "MTN" })
      .expect(404);
    await other.owner.as.post(`${at.path}/change/cancel`).expect(404);
    // The same wallet again is no change.
    await at.owner.as.post(`${at.path}/change/cancel`).expect(200);
    await stepUp(at.owner);
    expect(
      code(
        await at.owner.as
          .post(`${at.path}/change`, {
            msisdn: at.first.msisdn,
            network: "MTN",
          })
          .expect(409),
      ),
    ).toBe("CONFLICT");
    await at.owner.as
      .post(`${at.path}/change`, { msisdn: "12", network: "MTN" })
      .expect(400);

    // An operator without the permission sees no queue and decides nothing.
    const limited = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    expect(code(await limited.as.get("/wallets").expect(403))).toBe(
      "FORBIDDEN",
    );
    await limited.as
      .get(`/wallets/${at.shop.businessId}/${asked.accountId}`)
      .expect(403);
    await limited.as
      .post(`/wallets/${at.shop.businessId}/${asked.accountId}/decision`, {
        approve: true,
        reason: null,
      })
      .expect(403);
    const operator = await signedInOperator(app);
    expect(
      code(
        await operator.as
          .get(`/wallets/${at.shop.businessId}/${newId()}`)
          .expect(404),
      ),
    ).toBe("NOT_FOUND");
  });
});

describe("INV-8: a wallet, its payee and an attempt's destination never change", () => {
  it("is held by the database, whoever writes", async () => {
    const at = await shopWithWallet();
    const { first, shop } = at;
    const { attempt } = await startedPayment(shop);
    if (!attempt) throw new Error("no attempt");
    const other = await shopWithWallet();

    // The application's role may not even name these columns.
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.settlementAccount.updateMany({
          data: { msisdn: newPhone() },
          where: { id: first.id },
        }),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.paymentAttempt.updateMany({
          data: { settlementAccountId: other.first.id },
          where: { id: attempt.id },
        }),
      ),
    ).rejects.toThrow(/permission denied/);

    // And a role that may write every column is stopped by the triggers.
    const asOwnerRole = (sql: string) =>
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
        await tx.$executeRawUnsafe(sql);
      });
    await expect(
      asOwnerRole(
        `UPDATE settlement_account SET msisdn = '+233200000000' WHERE id = '${first.id}'`,
      ),
    ).rejects.toThrow(/wallet of settlement account .* cannot change/);
    await expect(
      asOwnerRole(
        `UPDATE settlement_account SET provider_payee_code = 'mem_payee_other' WHERE id = '${first.id}'`,
      ),
    ).rejects.toThrow(/payee of settlement account .* cannot change/);
    await expect(
      asOwnerRole(
        `UPDATE payment_attempt SET provider_payee_code = 'mem_payee_other' WHERE id = '${attempt.id}'`,
      ),
    ).rejects.toThrow(/destination of attempt .* cannot change/);
    // A wallet in use goes nowhere but towards retirement.
    await expect(
      asOwnerRole(
        `UPDATE settlement_account SET status = 'COOLING' WHERE id = '${first.id}'`,
      ),
    ).rejects.toThrow(/cannot go from ACTIVE to COOLING/);
    // One wallet takes payments at a time.
    await expect(
      opsDb.settlementAccount.create({
        data: {
          businessId: shop.businessId,
          id: newId(),
          msisdn: newPhone(),
          network: "MTN",
          provider: "memory",
          providerPayeeCode: "mem_payee_second",
          status: "ACTIVE",
        },
      }),
    ).rejects.toThrow(/Unique constraint/);
    // Nothing is ever deleted.
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.settlementAccount.deleteMany({ where: { id: first.id } }),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("has no way to edit a payee at the provider at all", async () => {
    // The port itself offers one thing to do with a payee: make it.
    const { memoryProvider } = await import("./infra/memory-provider");
    expect(
      Object.keys(memoryProvider(SECRET)).filter((name) => /payee/i.test(name)),
    ).toEqual(["createPayee"]);
  });
});
