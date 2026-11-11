import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import {
  entryLine,
  linkAmount,
  owesLine,
  recordRepayment,
  repaymentMessage,
  repaymentUrl,
  typedCedis,
} from "./credit";

describe("what a customer owes", () => {
  it("is said plainly, either way round", () => {
    expect(owesLine("15000")).toBe("Owes GHS 150.00");
    expect(owesLine("0")).toBe("Owes nothing");
    expect(owesLine("-2500")).toBe("Is owed GHS 25.00 by the shop");
  });
});

describe("a repayment link", () => {
  const link = {
    amount: "15000",
    expiresAt: "2026-11-17T10:00:00.000Z",
    number: "R-482913",
    path: "/pay/0123456789abcdefghijkl",
    state: "WAITING" as const,
  };

  it("opens the web app's own address", () => {
    expect(repaymentUrl("https://omari.example/pay", link.path)).toBe(
      "https://omari.example/pay/0123456789abcdefghijkl",
    );
  });

  it("is sent with who is asking, how much, and that no PIN is asked for", () => {
    const url = repaymentUrl("https://omari.example/pay", link.path);
    expect(repaymentMessage("Hafsa Stores", link, url)).toBe(
      "Hafsa Stores: you can pay GHS 150.00 of what you owe by mobile money here: https://omari.example/pay/0123456789abcdefghijkl (reference R-482913). Omari never asks for your PIN.",
    );
  });

  it("is for all that is owed unless a smaller amount is typed", () => {
    expect(linkAmount("", "15000")).toBeUndefined();
    expect(linkAmount(" 50 ", "15000")).toBe("5000");
    expect(linkAmount("150", "15000")).toBe("15000");
    expect(linkAmount("150.01", "15000")).toBeNull();
    expect(linkAmount("0", "15000")).toBeNull();
    expect(linkAmount("abc", "15000")).toBeNull();
  });
});

describe("cash a customer paid", () => {
  it("reads an amount in cedis, and nothing else", () => {
    expect(typedCedis(" 1,250.50 ")).toBe("125050");
    expect(typedCedis("60")).toBe("6000");
    for (const typed of ["", "0", "-5", "lots"])
      expect(typedCedis(typed)).toBeNull();
  });

  it("is queued for the server with an id made once, with no network", async () => {
    const db = await testDb();
    const customerId = "01900000-0000-7000-8000-000000000001";
    const now = new Date("2026-11-11T09:00:00.000Z");
    await recordRepayment(db, { amount: "6000", customerId }, now);
    const ops = await db.all<{
      occurred_at: string;
      payload: string;
      schema_version: number;
      type: string;
    }>("SELECT type, schema_version, occurred_at, payload FROM ops");
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({
      occurred_at: now.toISOString(),
      schema_version: 1,
      type: "credit.repayment",
    });
    const payload = JSON.parse(ops[0]?.payload ?? "{}") as Record<
      string,
      string
    >;
    expect(payload).toMatchObject({ amount: "6000", customerId });
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/);
    await expect(
      recordRepayment(db, { amount: "0", customerId }, now),
    ).rejects.toThrow();
  });
});

describe("a line of the credit book", () => {
  it("says what happened, how much, and why", () => {
    const entry = {
      amount: "-6000",
      at: "2026-11-11T09:00:00.000Z",
      by: "Ama",
      id: "e1",
      note: "cash at the shop",
      sale: null,
      type: "PAYMENT" as const,
      verified: false,
    };
    expect(entryLine(entry)).toBe("Paid: GHS 60.00 off. cash at the shop");
    expect(
      entryLine({
        ...entry,
        amount: "13800",
        note: null,
        sale: { id: "s1", number: "W9-428753" },
        type: "CHARGE",
      }),
    ).toBe("Bought on credit: GHS 138.00 added, sale W9-428753");
    expect(entryLine({ ...entry, note: null, verified: true })).toBe(
      "Paid (confirmed): GHS 60.00 off",
    );
  });
});
