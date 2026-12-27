import { describe, expect, it } from "vitest";

import {
  addRestock,
  createStock,
  batchLine,
  comesTo,
  lineCost,
  lineProblems,
  marginWords,
  type ReceiptLineDraft,
  arrivalLines,
  sentLine,
  stockLine,
  transferLine,
  transferProblems,
  transferTitle,
  typedDay,
  writeOffQuantity,
} from "./stock";

const line = (change: Partial<ReceiptLineDraft> = {}): ReceiptLineDraft => ({
  baseUnit: "piece",
  batch: "",
  cost: "",
  count: "3",
  expiresOn: "",
  id: "l",
  name: "Milo",
  tracksBatches: false,
  unit: { factor: "24000", id: "u", name: "carton" },
  ...change,
});

describe("one item's stock", () => {
  it("is asked for by its id, never looked for by name", async () => {
    const asked: string[] = [];
    const api = createStock({
      request: (method, path) => {
        asked.push(`${method} ${path}`);
        return Promise.resolve({ positions: [] });
      },
    });
    await api.item("shop", "variant");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^GET .*\/businesses\/shop\/stock\/variant$/);
  });
});

describe("a receipt line as typed", () => {
  it("reads with a count, with or without a cost", () => {
    expect(lineProblems(line())).toEqual({});
    expect(lineProblems(line({ cost: "1,000.50" }))).toEqual({});
  });

  it("says what is wrong", () => {
    expect(Object.keys(lineProblems(line({ count: "" })))).toEqual(["count"]);
    expect(Object.keys(lineProblems(line({ count: "0" })))).toEqual(["count"]);
    expect(Object.keys(lineProblems(line({ cost: "ten" })))).toEqual(["cost"]);
    expect(
      Object.keys(lineProblems(line({ cost: "-1", count: "x" }))).sort(),
    ).toEqual(["cost", "count"]);
  });

  it("says how many base units it comes to", () => {
    expect(comesTo(line())).toBe("72 piece");
    expect(
      comesTo(
        line({ count: "2", unit: { factor: "500", id: "u", name: "half" } }),
      ),
    ).toBe("1 piece");
    expect(comesTo(line({ count: "abc" }))).toBeNull();
  });
});

describe("stockLine", () => {
  const row = {
    baseUnit: "kg",
    low: true,
    onHand: "2500",
    product: "Rice",
    productId: "p",
    reorderAt: null,
    variant: null,
    variantId: "v",
  };
  it("says what is on hand, and the level it is low at when there is one", () => {
    expect(stockLine(row)).toBe("2.5 kg on hand");
    expect(stockLine({ ...row, reorderAt: "5000" })).toBe(
      "2.5 kg on hand, low at 5 kg",
    );
  });
});

describe("a batch on a receipt line", () => {
  const tracked = (change: Partial<ReceiptLineDraft> = {}) =>
    line({ batch: "LOT-7", tracksBatches: true, ...change });

  it("is needed for a product that keeps batches, and only then", () => {
    expect(lineProblems(tracked())).toEqual({});
    expect(Object.keys(lineProblems(tracked({ batch: "  " })))).toEqual([
      "batch",
    ]);
    // A product that keeps none is not asked for one.
    expect(lineProblems(line({ batch: "", expiresOn: "nonsense" }))).toEqual(
      {},
    );
  });

  it("takes a last day as year-month-day, or none for goods that do not expire", () => {
    expect(lineProblems(tracked({ expiresOn: "2027-03-31" }))).toEqual({});
    expect(lineProblems(tracked({ expiresOn: "" }))).toEqual({});
    for (const wrong of ["31/03/2027", "2027-3-31", "2027-02-30", "soon"])
      expect(
        Object.keys(lineProblems(tracked({ expiresOn: wrong }))),
        wrong,
      ).toEqual(["expiresOn"]);
    expect(typedDay(" 2027-03-31 ")).toBe("2027-03-31");
    expect(typedDay("2027-02-30")).toBeNull();
  });
});

describe("a batch at a branch", () => {
  const batch = {
    baseUnit: "piece",
    branchId: "b",
    expiresOn: "2026-11-06",
    id: "x",
    number: "LOT-7",
    onHand: "6000",
    product: "Milo",
    variant: null,
    variantId: "v",
  };

  it("is said with what it holds and how it stands today", () => {
    expect(batchLine(batch, "2026-11-10")).toBe("6 piece. Expired 4 days ago");
    expect(batchLine({ ...batch, expiresOn: null }, "2026-11-10")).toBe(
      "6 piece. Does not expire",
    );
  });

  it("is written off for no more than it holds", () => {
    expect(writeOffQuantity("6", "6000")).toBe("6000");
    expect(writeOffQuantity(" 2.5 ", "6000")).toBe("2500");
    expect(writeOffQuantity("6.001", "6000")).toBeNull();
    expect(writeOffQuantity("0", "6000")).toBeNull();
    expect(writeOffQuantity("all", "6000")).toBeNull();
  });
});

describe("a transfer on the phone", () => {
  const sent = {
    baseQuantity: "72000",
    baseUnit: "piece",
    batch: null,
    count: "3000",
    id: "l1",
    product: "Milo",
    reason: null,
    received: null,
    unit: "carton",
    variant: null,
    variantId: "v",
  };

  it("is said the way it was packed", () => {
    expect(sentLine(sent)).toBe("3 carton (72 piece)");
    expect(sentLine({ ...sent, baseQuantity: "3000", unit: "piece" })).toBe(
      "3 piece",
    );
    const row = {
      from: { id: "a", name: "Main shop" },
      lines: 1,
      number: "T-076417",
      status: "SENT" as const,
      to: { id: "b", name: "Kejetia" },
    };
    expect(transferTitle(row)).toBe("T-076417, Main shop to Kejetia");
    expect(transferLine(row)).toBe("1 item. On its way");
    expect(transferLine({ ...row, lines: 3, status: "CANCELLED" })).toBe(
      "3 items. Called back",
    );
  });

  it("needs a count on each line it sends", () => {
    const draft = {
      baseUnit: "piece",
      batch: null,
      count: "3",
      id: "l",
      name: "Milo",
      unit: { factor: "24000", id: "u", name: "carton" },
    };
    expect(transferProblems(draft)).toEqual({});
    expect(Object.keys(transferProblems({ ...draft, count: "0" }))).toEqual([
      "count",
    ]);
    expect(Object.keys(transferProblems({ ...draft, count: "" }))).toEqual([
      "count",
    ]);
  });

  it("names only the lines that arrived different, each with its reason", () => {
    const transfer = { lines: [sent, { ...sent, id: "l2" }] };
    expect(arrivalLines(transfer, { l1: "3", l2: "3" }, {})).toEqual([]);
    expect(arrivalLines(transfer, {}, {})).toEqual([]);
    expect(
      arrivalLines(transfer, { l1: "2", l2: " 3 " }, { l1: "DAMAGE" }),
    ).toEqual([{ count: "2000", id: "l1", reason: "DAMAGE" }]);
    // None at all arrived, and no reason was chosen: a count put right.
    expect(arrivalLines(transfer, { l2: "0" }, {})).toEqual([
      { count: "0", id: "l2", reason: "CORRECTION" },
    ]);
    expect(arrivalLines(transfer, { l1: "two" }, {})).toBeNull();
    expect(arrivalLines(transfer, { l1: "-1" }, {})).toBeNull();
  });
});

describe("what came in", () => {
  const milo = {
    baseUnit: "piece",
    factor: "24000",
    imageUrl: null,
    lastCost: "84000",
    name: "Milo 400g",
    onHand: "0",
    price: "105000",
    tracksBatches: false,
    unit: "carton",
    unitId: "u1",
    variantId: "v1",
  };

  it("starts at what it last cost, and is counted up when pressed again", () => {
    const once = addRestock([], milo);
    expect(once[0]).toMatchObject({ cost: "840.00", count: "1" });
    const twice = addRestock(once, milo);
    expect(twice).toHaveLength(1);
    expect(twice[0] && lineCost(twice[0])).toBe(168_000n);
    // Goods in batches may come as two batches.
    const batches = { ...milo, tracksBatches: true };
    expect(addRestock(addRestock([], batches), batches)).toHaveLength(2);
  });

  it("says what is made on each, at the new price where there is one", () => {
    const [held] = addRestock([], milo);
    if (!held) throw new Error("no line");
    expect(marginWords(held)).toEqual([
      "It cost the same last time.",
      "You make GHS 210.00 on each at GHS 1,050.00.",
    ]);
    expect(marginWords({ ...held, cost: "900", price: "850" })).toEqual([
      "GHS 60.00 more than last time.",
      "You lose GHS 50.00 on each at GHS 850.00.",
    ]);
    expect(marginWords({ ...held, cost: "" })).toEqual([]);
    expect(lineProblems({ ...held, price: "abc" })).toHaveProperty("price");
  });

  it("is sent with its supplier, its price and what was paid", async () => {
    let sent: unknown;
    const api = createStock({
      request: (_method, _path, body) => {
        sent = body;
        return Promise.resolve({});
      },
    });
    const [held] = addRestock([], milo);
    await api.receive("shop", {
      branchId: "b",
      lines: held ? [{ ...held, price: "1100" }] : [],
      paid: "500",
      paidBy: "MOMO",
      receiptId: "r",
      reference: " INV-1 ",
      supplierId: "s",
    });
    expect(sent).toMatchObject({
      lines: [{ cost: "84000", count: "1000", price: "110000" }],
      paid: "50000",
      paidBy: "MOMO",
      reference: "INV-1",
      supplierId: "s",
    });
  });
});
