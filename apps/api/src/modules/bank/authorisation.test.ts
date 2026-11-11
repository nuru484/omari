import type {
  AuditEntryView,
  BankAccessView,
  BankBusinessRow,
  BankReadView,
} from "@omari/core";

import { afterAll, describe, expect, it } from "vitest";

import {
  newBank,
  signedInBankUser,
  type TestBankUser,
} from "../../../test/bank";
import { signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { shopWithOwner, stepUp, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * A business authorises a bank, and a bank reads nothing without it (design
 * 7.28, INV-16, scenario S22, build plan 10.2). Every refusal here is asked
 * of the API as the bank's person would ask it.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const code = (res: { body: unknown }) => (res.body as { code: string }).code;
const DAY = 24 * 3_600_000;

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const access = async (shop: TestShop) =>
  (await shop.owner.as.get(`${shop.path}/bank-access`).expect(200))
    .body as BankAccessView;
const reads = async (shop: TestShop) =>
  (
    (await shop.owner.as.get(`${shop.path}/bank-access/reads`).expect(200))
      .body as { reads: BankReadView[] }
  ).reads;
const listed = async (officer: TestBankUser) =>
  (
    (await officer.as.get("/businesses").expect(200)).body as {
      businesses: BankBusinessRow[];
    }
  ).businesses;

/** The owner authorises the officer's bank, with a fresh code. */
async function authorise(
  shop: TestShop,
  officer: { bankId: string },
  terms: object = {},
): Promise<string> {
  await stepUp(shop.owner);
  const made = await shop.owner.as
    .post(`${shop.path}/bank-access`, {
      bankId: officer.bankId,
      days: 365,
      historyMonths: 12,
      scope: "SALES",
      ...terms,
    })
    .expect(201);
  return (made.body as { id: string }).id;
}

describe("authorising a bank", () => {
  it("takes the owner, a fresh code and a bank Omari works with, and shows what stands", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const terms = {
      bankId: officer.bankId,
      days: 365,
      historyMonths: 12,
      scope: "SALES_AND_STOCK",
    };

    // The banks to choose from, and nothing authorised yet.
    const before = await access(shop);
    expect(before.authorisations).toEqual([]);
    expect(before.banks).toContainEqual({
      id: officer.bankId,
      name: officer.bankName,
    });

    // Without a fresh code, nothing is authorised.
    expect(
      code(
        await shop.owner.as.post(`${shop.path}/bank-access`, terms).expect(403),
      ),
    ).toBe("STEP_UP_REQUIRED");
    // Only what is offered may be chosen.
    await stepUp(shop.owner);
    await shop.owner.as
      .post(`${shop.path}/bank-access`, { ...terms, days: 9999 })
      .expect(400);
    const id = await authorise(shop, officer, terms);

    const after = await access(shop);
    expect(after.authorisations).toEqual([
      {
        bank: { id: officer.bankId, name: officer.bankName },
        endedAt: null,
        expiresAt: expect.any(String) as string,
        grantedAt: expect.any(String) as string,
        historyMonths: 12,
        id,
        scope: "SALES_AND_STOCK",
        state: "ACTIVE",
      },
    ]);
    const [standing] = after.authorisations;
    const length =
      Date.parse(standing?.expiresAt ?? "") -
      Date.parse(standing?.grantedAt ?? "");
    expect(Math.round(length / DAY)).toBe(365);

    // It is in the business's audit trail, in the owner's name.
    const trail = (
      await shop.owner.as
        .get(`${shop.path}/audit?action=bank_access.`)
        .expect(200)
    ).body as { entries: AuditEntryView[] };
    expect(trail.entries.map((entry) => entry.action)).toEqual([
      "bank_access.authorised",
    ]);
  });

  it("is the owner's alone, and of this business alone", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const manager = await shop.join("MANAGER");
    const terms = {
      bankId: officer.bankId,
      days: 30,
      historyMonths: 3,
      scope: "SALES",
    };

    await stepUp(manager);
    await manager.as.get(`${shop.path}/bank-access`).expect(403);
    await manager.as.post(`${shop.path}/bank-access`, terms).expect(403);

    // Another business's owner is told this one does not exist.
    await stepUp(other.owner);
    await other.owner.as.get(`${shop.path}/bank-access`).expect(404);
    await other.owner.as.post(`${shop.path}/bank-access`, terms).expect(404);
    const id = await authorise(shop, officer);
    await other.owner.as.post(`${shop.path}/bank-access/${id}/end`).expect(404);
    await other.owner.as
      .post(`${other.path}/bank-access/${id}/end`)
      .expect(404);
    expect((await access(shop)).authorisations[0]?.state).toBe("ACTIVE");
  });

  it("refuses a bank Omari does not work with", async () => {
    const shop = await shopWithOwner(app);
    const operator = await signedInOperator(app);
    const stopped = await newBank();
    await operator.as
      .post(`/banks/${stopped.id}/active`, { active: false })
      .expect(204);
    await stepUp(shop.owner);
    const terms = { days: 30, historyMonths: 3, scope: "SALES" };

    await shop.owner.as
      .post(`${shop.path}/bank-access`, { ...terms, bankId: stopped.id })
      .expect(404);
    await shop.owner.as
      .post(`${shop.path}/bank-access`, {
        ...terms,
        bankId: shop.businessId,
      })
      .expect(404);
    expect((await access(shop)).banks).not.toContainEqual(stopped);
  });

  it("keeps one authorisation of a bank standing: a new one ends the last", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const first = await authorise(shop, officer, { historyMonths: 3 });
    const second = await authorise(shop, officer, { historyMonths: 24 });

    const { authorisations } = await access(shop);
    expect(authorisations.map(({ id, state }) => [id, state])).toEqual([
      [second, "ACTIVE"],
      [first, "ENDED"],
    ]);
    expect((await listed(officer)).map((row) => row.historyMonths)).toEqual([
      24,
    ]);
  });
});

describe("no authorisation, no read (INV-16)", () => {
  it("shows a bank only the businesses that authorise it, and writes down each read where the owner sees it", async () => {
    const shop = await shopWithOwner(app);
    const unrelated = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const elsewhere = await signedInBankUser(app);

    // Before anything is authorised: nothing listed, nothing readable.
    expect(await listed(officer)).toEqual([]);
    await officer.as.get(`/businesses/${shop.businessId}`).expect(404);

    await authorise(shop, officer);
    expect(await listed(officer)).toEqual([
      {
        businessId: shop.businessId,
        expiresAt: expect.any(String) as string,
        historyMonths: 12,
        name: "Adwoa's Provisions",
        scope: "SALES",
      },
    ]);
    const profile = await officer.as
      .get(`/businesses/${shop.businessId}`)
      .expect(200);
    expect(profile.body).toMatchObject({
      businessId: shop.businessId,
      name: "Adwoa's Provisions",
    });

    // Another bank's person, and a business that authorised nobody.
    expect(await listed(elsewhere)).toEqual([]);
    await elsewhere.as.get(`/businesses/${shop.businessId}`).expect(404);
    await officer.as.get(`/businesses/${unrelated.businessId}`).expect(404);
    await officer.as.get("/businesses/not-an-id").expect(400);

    // The owner sees who read, for which bank, and when. A refusal is no read.
    expect(await reads(shop)).toEqual([
      {
        at: expect.any(String) as string,
        bank: officer.bankName,
        id: expect.any(String) as string,
        kind: "VIEW",
        reader: "Test Officer",
        reference: null,
        what: "profile",
      },
    ]);
    expect(await reads(unrelated)).toEqual([]);
  });

  it("stops at the very next request once the owner ends it, and keeps what was read on record (S22)", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const id = await authorise(shop, officer);
    await officer.as.get(`/businesses/${shop.businessId}`).expect(200);

    // Ending needs no code: stopping must be easy.
    await shop.owner.as.post(`${shop.path}/bank-access/${id}/end`).expect(204);

    const refused = await officer.as
      .get(`/businesses/${shop.businessId}`)
      .expect(403);
    expect(code(refused)).toBe("BANK_ACCESS_ENDED");
    expect(await listed(officer)).toEqual([]);
    expect((await access(shop)).authorisations).toMatchObject([
      { endedAt: expect.any(String) as string, id, state: "ENDED" },
    ]);
    // Ending twice changes nothing, and the earlier read is still there.
    await shop.owner.as.post(`${shop.path}/bank-access/${id}/end`).expect(204);
    expect((await reads(shop)).map((read) => read.what)).toEqual(["profile"]);
  });

  it("stops when its time runs out, when Omari stops working with the bank, and when the person is deactivated", async () => {
    const operator = await signedInOperator(app);
    const shop = await shopWithOwner(app);
    const bank = await newBank();
    const [officer, colleague] = [
      await signedInBankUser(app, bank),
      await signedInBankUser(app, bank),
    ];
    await authorise(shop, officer);
    const read = (who: TestBankUser) =>
      who.as.get(`/businesses/${shop.businessId}`);
    await read(officer).expect(200);

    await operator.as
      .post(`/banks/${bank.id}/users/${colleague.id}/active`, { active: false })
      .expect(204);
    await read(colleague).expect(401);
    await read(officer).expect(200);

    // Its year is over.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`UPDATE data_authorization SET granted_at = now() - interval '366 days', expires_at = now() - interval '1 day'`;
    });
    expect(code(await read(officer).expect(403))).toBe("BANK_ACCESS_ENDED");
    expect(await listed(officer)).toEqual([]);
    expect((await access(shop)).authorisations[0]?.state).toBe("EXPIRED");

    // A fresh one stands until Omari stops working with the bank.
    await authorise(shop, officer);
    await read(officer).expect(200);
    await operator.as
      .post(`/banks/${bank.id}/active`, { active: false })
      .expect(204);
    await read(officer).expect(401);
  });
});
