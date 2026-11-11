import type { AddressInfo } from "node:net";

import { Money } from "@omari/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { searchLocal } from "../../../../mobile/src/lib/catalogue-local";
import {
  addItem,
  changeLine,
  completeSale,
  draftTotals,
  emptyDraft,
  readTax,
  writeDraft,
} from "../../../../mobile/src/lib/counter";
import { syncNow } from "../../../../mobile/src/lib/sync";
import { approvedShop, phoneAt } from "../../../test/phones";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { saveTaxSettings } from "./tax.usecase";

/*
 * Tax from the counter to the server (design 7.23, build plan 7.2): the
 * phone's own code pulls the rules, charges by them with no network, and
 * the sale it sends is kept by the real API with the same tax to the
 * pesewa. Only the screen is missing.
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

describe("a phone charging tax at the counter", () => {
  it.each([
    { inclusive: false, tax: 2700n, total: 16_200n },
    { inclusive: true, tax: 2250n, total: 13_500n },
  ])(
    "charges what the server keeps, with tax $tax on a basket of GHS 135.00 (prices hold it: $inclusive)",
    async ({ inclusive, tax, total }) => {
      const owner = await phoneAt(baseUrl);
      const shop = await approvedShop(owner.personId);
      await owner.manage.setPin(shop.businessId, "482915");
      const device = await owner.manage.registerDevice(shop.businessId, {
        branchId: shop.branchId,
        name: "Counter phone",
      });
      // Before tax is on the phone charges none.
      await syncNow(owner.db, owner.api);
      expect((await readTax(owner.db)).enabled).toBe(false);
      await saveTaxSettings(
        { personId: owner.personId, via: "APP" },
        shop.businessId,
        { enabled: true, inclusive, tin: "C0012345678" },
      );
      await syncNow(owner.db, owner.api);
      expect(await readTax(owner.db)).toMatchObject({
        enabled: true,
        inclusive,
      });

      // Three Milo at GHS 45.00, sold with no network.
      const [milo] = await searchLocal(owner.db, "milo");
      if (!milo) throw new Error("the phone holds no Milo");
      let draft = addItem(emptyDraft(), milo);
      draft = changeLine(draft, draft.lines[0]?.id ?? "", { count: "3000" });
      await writeDraft(owner.db, draft);
      const totals = draftTotals(draft, await readTax(owner.db));
      expect(totals).toMatchObject({ tax, taxInclusive: inclusive, total });
      const sale = await completeSale(owner.db, device.code, [
        {
          amount: Money.toWire(totals.total),
          id: draft.lines[0]?.id.replace(/.$/, "f") ?? "",
          method: "CASH",
          reference: null,
        },
      ]);

      expect(await syncNow(owner.db, owner.api)).toMatchObject({
        error: null,
        waiting: 0,
      });
      const kept = await withTenant(shop.businessId, (tx) =>
        tx.sale.findFirstOrThrow({
          include: { lines: true },
          where: { id: sale.id },
        }),
      );
      // The same tax, to the pesewa, and nothing for anyone to look at.
      expect(kept).toMatchObject({
        flags: [],
        status: "COMPLETED",
        tax,
        taxInclusive: inclusive,
        total,
      });
      expect(kept.lines[0]).toMatchObject({
        tax,
        taxAdded: inclusive ? 0n : tax,
      });
      expect(
        (kept.taxParts as { name: string }[]).map((part) => part.name),
      ).toEqual(["VAT", "GETFund Levy", "NHIL"]);
    },
  );
});
