import type { DailyReport, ReportState } from "@omari/core";
import { describe, expect, it } from "vitest";

import {
  periods,
  reportHtml,
  reportParts,
  stateNotes,
  todayLines,
} from "./reports";

const state: ReportState = { unsynced: [], updatedAt: null, updating: false };

describe("a report on the phone", () => {
  it("reads the daily summary for one day and the rest for a span", () => {
    expect(periods("daily", "2026-03-01")).toEqual([
      { from: "2026-03-01", label: "Today", to: "2026-03-01" },
      { from: "2026-02-28", label: "Yesterday", to: "2026-02-28" },
    ]);
    expect(periods("sales", "2026-03-10").slice(1)).toEqual([
      { from: "2026-03-04", label: "Last 7 days", to: "2026-03-10" },
      { from: "2026-03-01", label: "This month", to: "2026-03-10" },
      { from: "2026-02-01", label: "Last month", to: "2026-02-28" },
    ]);
  });

  it("says a day as parts, with what stands behind each way of paying", () => {
    const day: DailyReport = {
      byMethod: [
        { amount: "9000", count: 2, method: "CASH", verified: false },
        { amount: "4500", count: 1, method: "QR", verified: true },
      ],
      byStaff: [
        {
          discount: "0",
          name: null,
          returned: "0",
          returns: 0,
          sales: 1,
          total: "4500",
        },
      ],
      day: "2026-03-10",
      discount: "0",
      net: "13500",
      pending: { amount: "0", count: 0 },
      returned: "0",
      returns: 0,
      sales: 3,
      state,
      tax: "0",
      total: "13500",
    };
    const [figures, paid, sold] = reportParts("daily", day);
    expect(figures?.rows[0]).toEqual(["Sold, 3 sales", "GHS 135.00"]);
    expect(paid?.rows.map(([label]) => label)).toEqual([
      "Cash, recorded by you, 2 sales",
      "Mobile money (QR), confirmed by the provider, 1 sale",
    ]);
    expect(sold?.rows[0]).toEqual([
      "Customers, at the shop's code, 1 sale",
      "GHS 45.00",
    ]);
    // What compares things carries a figure for each row, to draw a bar from.
    expect(figures?.values).toBeUndefined();
    expect(paid?.values).toEqual([9000, 4500]);
    expect(sold?.values).toEqual([4500]);
  });

  it("says where today stands and what needs someone, for Home", () => {
    const today = todayLines(
      {
        byMethod: [
          { amount: "9000", count: 2, method: "CASH", verified: false },
          { amount: "4500", count: 1, method: "QR", verified: true },
          { amount: "2000", count: 1, method: "CREDIT", verified: false },
        ],
        byStaff: [],
        day: "2026-03-10",
        discount: "0",
        net: "15500",
        pending: { amount: "5000", count: 1 },
        returned: "0",
        returns: 0,
        sales: 4,
        state,
        tax: "0",
        total: "15500",
      },
      {
        expiring: [],
        items: 3,
        low: [
          {
            baseUnit: "piece",
            name: "Milo",
            onHand: "1000",
            reorderAt: "5000",
          },
        ],
        movements: [],
        negative: 0,
        state,
        variances: { counts: 0, lines: 0 },
      },
      {
        flagged: [],
        held: 2,
        payments: [
          { kind: "LATE_PAYMENT", open: 1, resolved: 4 },
          { kind: "AMOUNT_MISMATCH", open: 2, resolved: 0 },
        ],
        state,
      },
    );
    expect(today.rows).toEqual([
      ["Sold today, 4 sales", "GHS 155.00"],
      ["Mobile money", "GHS 45.00"],
      ["Cash and transfers", "GHS 90.00"],
      ["On credit", "GHS 20.00"],
      ["Mobile money waiting", "GHS 50.00"],
    ]);
    expect(today.attention).toEqual([
      { go: "stock", text: "1 item running low" },
      { go: "issues", text: "3 payments to look at" },
    ]);
  });

  it("says which phones are behind, and no time for what is read as it stands", () => {
    const behind: ReportState = {
      unsynced: [
        {
          deviceId: "d1",
          lastSeenAt: null,
          name: "Efua",
          phone: "Counter 2",
          since: "2026-03-09T08:00:00.000Z",
        },
      ],
      updatedAt: "2026-03-10T09:00:00.000Z",
      updating: true,
    };
    expect(stateNotes("sales", behind).map((note) => note.tone)).toEqual([
      "warning",
      "info",
      "info",
    ]);
    expect(stateNotes("sales", behind)[0]?.text).toContain("Counter 2");
    expect(stateNotes("stock", state)).toEqual([]);
    expect(stateNotes("daily", state)[0]?.text).toBe(
      "Nothing was sold, returned or spent in these days.",
    );
  });

  it("prints names as text, never as markup", () => {
    const html = reportHtml({
      business: "Ama & Sons <b>",
      days: "10 Mar 2026",
      notes: [],
      parts: [
        { rows: [['<script>alert("x")</script>', "GHS 1.00"]], title: "Low" },
        { empty: "Nothing.", rows: [] },
      ],
      title: "Stock",
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain("Ama &amp; Sons &lt;b&gt;");
    expect(html).toContain("<p>Nothing.</p>");
  });
});
