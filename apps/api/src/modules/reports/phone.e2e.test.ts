import type { AddressInfo } from "node:net";

import { Money, newId } from "@omari/core";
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
import {
  periods,
  reportHtml,
  reportParts,
  stateNotes,
  todayLines,
} from "../../../../mobile/src/lib/reports";
import { syncNow } from "../../../../mobile/src/lib/sync";
import { approvedShop, phoneAt } from "../../../test/phones";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { dirtyFromEvent, recomputeRollups, ROLLUP_EVENTS } from "./rollups";

/*
 * The phone's own code for reports against the real API over HTTP (build
 * plan 7.4, UI-SPEC items 224 to 228): a sale made at the counter with no
 * network is in the day's figures once it is sent and the day worked out,
 * and the page that prints says the same. Only the screen is missing.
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

describe("an owner's phone and the business's reports", () => {
  it("reads the day, sales, stock and credit, and puts a printed report on record", async () => {
    const owner = await phoneAt(baseUrl);
    const { branchId, businessId } = await approvedShop(owner.personId);
    await owner.manage.setPin(businessId, "482915");
    const device = await owner.manage.registerDevice(businessId, {
      branchId,
      name: "Counter phone",
    });
    await syncNow(owner.db, owner.api);

    // Three Milo at GHS 45.00, for cash, with no network.
    const [milo] = await searchLocal(owner.db, "milo");
    if (!milo) throw new Error("the phone holds no Milo");
    let draft = addItem(emptyDraft(), milo);
    draft = changeLine(draft, draft.lines[0]?.id ?? "", { count: "3000" });
    await writeDraft(owner.db, draft);
    const totals = draftTotals(draft, await readTax(owner.db));
    await completeSale(owner.db, device.code, [
      {
        amount: Money.toWire(totals.total),
        // Its own id: a line's id with the last character changed was the
        // line's own id one time in sixteen.
        id: newId(),
        method: "CASH",
        reference: null,
      },
    ]);
    expect(await syncNow(owner.db, owner.api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    // What the worker does: the sale's event marks its day, and the day is worked out.
    for (const event of await opsDb.outboxEvent.findMany({
      where: { businessId, type: { in: [...ROLLUP_EVENTS] } },
    }))
      await dirtyFromEvent({
        aggregateId: event.aggregateId,
        businessId: event.businessId,
        payload: event.payload,
        type: event.type,
      });
    await recomputeRollups(50, { businessId });

    const today = new Date().toISOString().slice(0, 10);
    const [day] = periods("daily", today);
    const [, , month] = periods("sales", today);
    if (!day || !month) throw new Error("no period");

    const daily = await owner.manage.report(businessId, "daily", day);
    const parts = reportParts("daily", daily);
    expect(parts[0]?.rows.slice(0, 3)).toEqual([
      ["Sold, 1 sale", "GHS 135.00"],
      ["Returned, 0 returns", "GHS 0.00"],
      ["Sold, less returns", "GHS 135.00"],
    ]);
    expect(parts[1]?.rows).toEqual([
      ["Cash, recorded by you, 1 sale", "GHS 135.00"],
    ]);
    expect(parts[2]?.rows).toEqual([["Adwoa, 1 sale", "GHS 135.00"]]);
    // Its figures were worked out a moment ago, and no phone is behind.
    const notes = stateNotes("daily", daily.state);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.text).toMatch(/^Figures last worked out /);

    const sales = await owner.manage.report(businessId, "sales", {
      ...month,
      branchId,
    });
    expect(sales.totals).toMatchObject({
      detailed: "13500",
      reported: "13500",
      sales: 1,
      total: "13500",
      verified: "0",
    });
    expect(reportParts("sales", sales).at(-1)?.rows).toHaveLength(1);

    // One counted item is on record, and none is below nothing.
    const stock = await owner.manage.report(businessId, "stock", month);
    expect(stock).toMatchObject({ items: 1, negative: 0 });
    expect(reportParts("stock", stock)[0]?.rows[0]).toEqual([
      "Items with stock on record",
      "1",
    ]);
    const credit = await owner.manage.report(businessId, "credit", month);
    expect(reportParts("credit", credit)[0]?.rows[0]).toEqual([
      "Owed to you now",
      "GHS 0.00",
    ]);

    // Home says the same day, and nothing needs anyone (item 223).
    const look = await owner.manage.report(businessId, "exceptions", month);
    expect(todayLines(daily, stock, look)).toEqual({
      attention: [],
      rows: [
        ["Sold today, 1 sale", "GHS 135.00"],
        ["Confirmed by the provider", "GHS 0.00"],
        ["Recorded by you", "GHS 135.00"],
        ["Mobile money waiting, 0 payments", "GHS 0.00"],
      ],
    });

    // The page that leaves the phone says what the screen said.
    const html = reportHtml({
      business: "Adwoa's Provisions",
      days: "Today",
      notes: notes.map((note) => note.text),
      parts,
      title: "Daily summary",
    });
    expect(html).toContain("<td>Sold, 1 sale</td>");
    expect(html).toContain("GHS 135.00");

    await owner.manage.reportTaken(businessId, "daily", day);
    expect(
      await opsDb.auditEvent.count({
        where: { action: "report.exported", businessId },
      }),
    ).toBe(1);

    // A period the server does not take is refused, not guessed at.
    await expect(
      owner.manage.report(businessId, "sales", {
        from: today,
        to: "2020-01-01",
      }),
    ).rejects.toBeDefined();
  });
});
