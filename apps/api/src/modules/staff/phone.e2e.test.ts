import type { AddressInfo } from "node:net";

import { newId, Quantity } from "@omari/core";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { searchLocal } from "../../../../mobile/src/lib/catalogue-local";
import {
  addItem,
  askOverride,
  changeLine,
  completeSale,
  draftTotals,
  emptyDraft,
  saleDetail,
  writeDraft,
} from "../../../../mobile/src/lib/counter";
import { addCustomer } from "../../../../mobile/src/lib/customers";
import { setupStep } from "../../../../mobile/src/lib/manage";
import {
  returnOf,
  saleForReturn,
  sendReturn,
} from "../../../../mobile/src/lib/returns";
import { placeFor } from "../../../../mobile/src/lib/onboarding";
import { queuedOps, recordCashSale } from "../../../../mobile/src/lib/sales";
import {
  activeStaff,
  listLocalStaff,
  type Sha256,
  unlockWithPin,
} from "../../../../mobile/src/lib/staff";
import { readShop, syncNow } from "../../../../mobile/src/lib/sync";
import { newPhone } from "../../../test/person";
import { approvedShop, phoneAt } from "../../../test/phones";
import { attachGap, sendAttachment } from "../../../../mobile/src/lib/attach";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Phase 1's exit path with the phones' own code against the real API over
 * HTTP: an approved owner sets up their phone, adds a cashier who activates
 * a second phone, and staff switch by PIN.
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
  await Promise.all([opsDb.$disconnect(), appDb.$disconnect()]);
});

const sha256: Sha256 = (text) =>
  Promise.resolve(createHash("sha256").update(text).digest("hex"));

const phone = (number?: string) => phoneAt(baseUrl, number);

const sellers = (businessId: string) =>
  withTenant(businessId, (tx) =>
    tx.sale.findMany({
      orderBy: { number: "asc" },
      select: { number: true, seller: { select: { name: true } } },
    }),
  );

describe("an owner and a cashier on their phones", () => {
  it("the owner sets up a phone, the cashier activates a second one, and staff switch by PIN", async () => {
    // The owner, already approved, opens the app: PIN first, then this phone.
    const owner = await phone();
    const shop = await approvedShop(owner.personId);
    const basket = [{ quantity: "1000", variantId: shop.variantId }];
    const mine = async () => {
      const memberships = await owner.onboarding.memberships();
      const at = placeFor(memberships);
      const membership = memberships.find(
        (m) => m.businessId === at.businessId,
      );
      if (!membership) throw new Error("no membership");
      return { at, membership };
    };

    const first = await mine();
    expect(first.at).toEqual({ businessId: shop.businessId, place: "HOME" });
    expect(setupStep(first.membership, await owner.manage.device())).toBe(
      "PIN",
    );
    await owner.manage.setPin(shop.businessId, "482915");
    expect(setupStep((await mine()).membership, null)).toBe("PHONE");

    const registered = await owner.manage.registerDevice(shop.businessId, {
      branchId: shop.branchId,
      name: "Counter phone",
    });
    // The owner's own phone needs nobody's approval.
    expect(registered.status).toBe("ACTIVE");
    expect(
      setupStep((await mine()).membership, await owner.manage.device()),
    ).toBe("READY");

    // It syncs as the owner's session: no seeded token anywhere.
    expect(await syncNow(owner.db, owner.api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    expect(await readShop(owner.db)).toMatchObject({
      business: "Adwoa's Provisions",
      deviceCode: registered.code,
    });
    expect(await listLocalStaff(owner.db)).toEqual([
      {
        id: first.membership.membershipId,
        locked: false,
        name: "Adwoa",
        role: "OWNER",
      },
    ]);

    // The owner invites a cashier, who signs up on a second phone.
    const cashierNumber = newPhone();
    await owner.manage.invite(shop.businessId, {
      allBranches: true,
      branchIds: [],
      name: "Kofi",
      phone: cashierNumber,
      role: "CASHIER",
    });
    const cashier = await phone(cashierNumber);
    expect(placeFor(await cashier.onboarding.memberships())).toEqual({
      businessId: null,
      place: "APPLY",
    });
    const [offer] = await cashier.manage.myInvitations();
    expect(offer).toMatchObject({
      businessName: "Adwoa's Provisions",
      role: "CASHIER",
    });
    if (!offer) throw new Error("no offer");

    await cashier.manage.acceptInvitation(offer);

    const [joined] = await cashier.onboarding.memberships();
    if (!joined) throw new Error("not a member");
    expect(placeFor([joined]).place).toBe("HOME");
    expect(setupStep(joined, null)).toBe("PIN");
    await cashier.manage.setPin(shop.businessId, "719203");
    const waiting = await cashier.manage.registerDevice(shop.businessId, {
      branchId: shop.branchId,
      name: "Kofi's phone",
    });
    expect(waiting.status).toBe("PENDING");
    expect(
      setupStep({ ...joined, hasPin: true }, await cashier.manage.device()),
    ).toBe("WAITING");
    // Until it is approved, the second phone gets nothing.
    expect((await syncNow(cashier.db, cashier.api)).error).toBe(
      "DEVICE_PENDING",
    );

    // The owner sees it waiting in Phones, and approves it.
    const phones = await owner.manage.devices(shop.businessId);
    expect(phones.map((device) => [device.name, device.status])).toEqual([
      ["Kofi's phone", "PENDING"],
      ["Counter phone", "ACTIVE"],
    ]);
    await owner.manage.approveDevice(shop.businessId, waiting.id);

    expect(await syncNow(cashier.db, cashier.api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    // The cashier's phone holds the cashier, and not the owner above them.
    expect(
      (await listLocalStaff(cashier.db)).map((member) => member.name),
    ).toEqual(["Kofi"]);

    // Each sells on their own phone, with their own PIN and no network needed.
    expect(
      await unlockWithPin(cashier.db, joined.membershipId, "719203", sha256),
    ).toBe("OK");
    await recordCashSale(cashier.db, waiting.code, basket);
    expect(
      await unlockWithPin(
        owner.db,
        first.membership.membershipId,
        "482915",
        sha256,
      ),
    ).toBe("OK");
    await recordCashSale(owner.db, registered.code, basket);

    // On the owner's shared phone, the cashier takes over by PIN.
    await syncNow(owner.db, owner.api);
    expect(
      (await listLocalStaff(owner.db)).map((member) => member.name),
    ).toEqual(["Adwoa", "Kofi"]);
    expect(
      await unlockWithPin(owner.db, joined.membershipId, "482915", sha256),
    ).toBe("WRONG");
    expect((await activeStaff(owner.db))?.name).toBe("Adwoa");
    expect(
      await unlockWithPin(owner.db, joined.membershipId, "719203", sha256),
    ).toBe("OK");
    await recordCashSale(owner.db, registered.code, basket);
    expect(await queuedOps(owner.db)).toHaveLength(1);

    await syncNow(owner.db, owner.api);
    await syncNow(cashier.db, cashier.api);

    // Every sale carries the name of whoever was active when it was made.
    const made = await sellers(shop.businessId);
    expect(
      made.map((sale) => [sale.number.slice(0, 2), sale.seller?.name]).sort(),
    ).toEqual(
      [
        [waiting.code, "Kofi"],
        [registered.code, "Adwoa"],
        [registered.code, "Kofi"],
      ].sort(),
    );

    // The stock gets a cost. The owner's phone is sent it; the cashier's
    // phone holds no cost anywhere in its store (design 7.10).
    await opsDb.stockPosition.updateMany({
      data: { averageCost: 3_800_000n, updatedAt: new Date() },
      where: { businessId: shop.businessId },
    });
    await syncNow(owner.db, owner.api);
    await syncNow(cashier.db, cashier.api);
    const costOn = async (db: typeof owner.db) =>
      (
        await db.all<{ average_cost: null | string }>(
          "SELECT average_cost FROM variants",
        )
      ).map((row) => row.average_cost);
    expect(await costOn(owner.db)).toEqual(["3800000"]);
    expect(await costOn(cashier.db)).toEqual([null]);
    const tables = await cashier.db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    const everything = JSON.stringify(
      await Promise.all(
        tables.map(({ name }) => cashier.db.all(`SELECT * FROM ${name}`)),
      ),
    );
    expect(everything).toContain("Milo 400g");
    expect(everything).not.toContain("3800000");

    // A revoked phone stops working at its next contact.
    await owner.manage.revokeDevice(shop.businessId, waiting.id);
    expect((await syncNow(cashier.db, cashier.api)).error).toBe(
      "DEVICE_REVOKED",
    );
    expect(await cashier.manage.device()).toBeNull();
  });

  it("sells at the counter with no network: a discount, part on credit, and a receipt to share", async () => {
    const owner = await phone();
    const shop = await approvedShop(owner.personId);
    await owner.manage.setPin(shop.businessId, "482915");
    const device = await owner.manage.registerDevice(shop.businessId, {
      branchId: shop.branchId,
      name: "Counter phone",
    });
    await syncNow(owner.db, owner.api);

    // With no network: three Milo, two cedis off, to a customer added here.
    const [milo] = await searchLocal(owner.db, "milo");
    if (!milo) throw new Error("the phone holds no Milo");
    const ama = await addCustomer(owner.db, {
      name: "Ama Mensah",
      phone: newPhone(),
    });
    let draft = addItem(emptyDraft(), milo);
    draft = changeLine(draft, draft.lines[0]?.id ?? "", {
      count: "3000",
      discount: "200",
    });
    draft = { ...draft, customerId: ama.id };
    expect(draftTotals(draft).total).toBe(13_300n);
    await writeDraft(owner.db, draft);
    const sale = await completeSale(owner.db, device.code, [
      { amount: "10000", id: newId(), method: "CASH", reference: null },
      { amount: "3300", id: newId(), method: "CREDIT", reference: null },
    ]);
    expect((await searchLocal(owner.db, "milo"))[0]?.onHand).toBe("17000");

    // The receipt's link was made on the phone; it opens once the sale is in.
    const receipt = () =>
      fetch(`${baseUrl}/v1/receipts/${sale.receiptToken ?? ""}`);
    expect((await receipt()).status).toBe(404);
    expect(await syncNow(owner.db, owner.api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    const shown = await receipt();
    expect(shown.status).toBe(200);
    expect(await shown.json()).toMatchObject({
      lines: [{ count: "3000", lineTotal: "13300", name: "Milo 400g, piece" }],
      number: sale.number,
      total: "13300",
    });

    const kept = await withTenant(shop.businessId, async (tx) => ({
      customer: await tx.customer.findFirst({
        select: { balance: true, name: true },
        where: { id: ama.id },
      }),
      stock: await tx.stockPosition.findFirst({
        select: { onHand: true },
        where: { variantId: shop.variantId },
      }),
    }));
    expect(kept).toEqual({
      customer: { balance: 3300n, name: "Ama Mensah" },
      stock: { onHand: 17_000n },
    });
    // The phone's own figure agrees with the server's after the pull.
    expect((await searchLocal(owner.db, "milo"))[0]?.onHand).toBe("17000");

    // One comes back: the phone reads what can still be returned from the
    // server, and the refund comes off what Ama owes before any cash.
    const held = await saleForReturn(owner.api, sale.id);
    expect(held.lines[0]).toMatchObject({ count: "3000", returned: "0" });
    const line = held.lines[0]?.id ?? "";
    const back = returnOf(
      held,
      [{ count: Quantity.of(1000n), restock: true, saleLineId: line }],
      {
        id: newId(),
        method: "CASH",
        note: "",
        overrideId: null,
        reason: "CHANGED_MIND",
      },
    );
    // A third of GHS 133.00 is 44.33: 33.00 off the credit, 11.33 in cash.
    expect(
      back.refunds.map((refund) => [refund.method, refund.amount]),
    ).toEqual([
      ["CREDIT_REDUCTION", "3300"],
      ["CASH", "1133"],
    ]);
    expect(await sendReturn(owner.db, owner.api, sale.id, back)).toMatchObject({
      by: "Adwoa",
      total: "4433",
    });
    // Sent again after a lost answer, it is still one return.
    await sendReturn(owner.db, owner.api, sale.id, back);
    expect((await saleForReturn(owner.api, sale.id)).lines[0]?.returned).toBe(
      "1000",
    );
    await syncNow(owner.db, owner.api);
    expect((await searchLocal(owner.db, "milo"))[0]?.onHand).toBe("18000");
    expect(
      await withTenant(shop.businessId, (tx) =>
        tx.customer.findFirst({
          select: { balance: true },
          where: { id: ama.id },
        }),
      ),
    ).toEqual({ balance: 0n });

    // A quick sale of GHS 90.00 in the rush, with no items; later the
    // owner says what it was: two Milo. The amount must match exactly.
    await writeDraft(owner.db, {
      ...emptyDraft(),
      amount: "9000",
      kind: "AMOUNT_ONLY",
      note: "Rush hour",
    });
    const quick = await completeSale(owner.db, device.code, [
      { amount: "9000", id: newId(), method: "CASH", reference: null },
    ]);
    await syncNow(owner.db, owner.api);
    expect((await saleForReturn(owner.api, quick.id)).needsDetails).toBe(true);
    const one = addItem(emptyDraft(), milo);
    expect(attachGap(one, quick.total)).toBe(4500n);
    await expect(
      sendAttachment(owner.db, owner.api, quick.id, newId(), one),
    ).rejects.toMatchObject({ code: "AMOUNT_MISMATCH" });
    const two = addItem(one, milo);
    expect(attachGap(two, quick.total)).toBe(0n);
    const attachmentId = newId();
    await sendAttachment(owner.db, owner.api, quick.id, attachmentId, two);
    await sendAttachment(owner.db, owner.api, quick.id, attachmentId, two);
    const attached = await saleForReturn(owner.api, quick.id);
    expect(attached).toMatchObject({
      lines: [{ count: "2000", lineTotal: "9000", name: "Milo 400g, piece" }],
      needsDetails: false,
      total: "9000",
    });
    // The phone's own copy of the sale shows the products too.
    expect((await saleDetail(owner.db, quick.id))?.record?.lines).toHaveLength(
      1,
    );
    await syncNow(owner.db, owner.api);
    expect((await searchLocal(owner.db, "milo"))[0]?.onHand).toBe("16000");

    // A manager's PIN approves a discount while online; a wrong one does not.
    expect(await askOverride(owner.db, owner.api, "482915")).toMatchObject({
      by: "Adwoa",
    });
    await expect(askOverride(owner.db, owner.api, "000000")).rejects.toThrow();
  });
});
