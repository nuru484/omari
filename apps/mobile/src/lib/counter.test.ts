import { usualAccess } from "@omari/core";
import {
  checkSaleRecord2,
  Money,
  type PhoneTax,
  zSaleRecord2,
  zSyncOp,
} from "@omari/core";
import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import {
  findBarcode,
  type LocalItem,
  recentItems,
  searchLocal,
  unitsOf,
} from "./catalogue-local";
import {
  addItem,
  approvalNeeded,
  cashGiven,
  changeLine,
  completeSale,
  type DraftTender,
  draftTotals,
  emptyDraft,
  readDraft,
  readTax,
  saleDetail,
  stillDue,
  TAX,
  updateDraft,
  writeDraft,
  expiredInDraft,
} from "./counter";
import { addCustomer, settleCustomer } from "./customers";
import type { Db } from "./db/db";
import { setMeta } from "./db/schema";
import { listSales, queuedOps } from "./sales";

const id = (n: number) =>
  `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const at = new Date("2026-11-10T09:30:00.000Z");

/** A phone holding Milo (piece 4.50, carton of 24 at 100.00) and rice by the kilo (12.05). */
async function shopDb(): Promise<Db> {
  const db = await testDb();
  await db.exec(`
    INSERT INTO products (id, name, kind, status) VALUES
      ('${id(1)}', 'Milo 400g', 'STOCKED', 'ACTIVE'),
      ('${id(2)}', 'Rice', 'STOCKED', 'ACTIVE');
    INSERT INTO variants (id, name, price, on_hand, product_id, base_unit, status) VALUES
      ('${id(1)}', 'Milo 400g', '450', '48000', '${id(1)}', 'piece', 'ACTIVE'),
      ('${id(2)}', 'Rice', '1205', '10000', '${id(2)}', 'kg', 'ACTIVE');
    INSERT INTO units (id, variant_id, name, factor, price, barcode, status) VALUES
      ('${id(11)}', '${id(1)}', 'piece', '1000', '450', NULL, 'ACTIVE'),
      ('${id(12)}', '${id(1)}', 'carton', '24000', '10000', '6001234567890', 'ACTIVE'),
      ('${id(21)}', '${id(2)}', 'kg', '1000', '1205', NULL, 'ACTIVE');
  `);
  return db;
}

const item = async (db: Db, text: string): Promise<LocalItem> => {
  const [found] = await searchLocal(db, text);
  if (!found) throw new Error(`nothing called ${text}`);
  return found;
};
const barcoded = async (db: Db, barcode: string): Promise<LocalItem> => {
  const found = await findBarcode(db, barcode);
  if (!found) throw new Error(`nothing with the barcode ${barcode}`);
  return found;
};
const tender = (
  method: DraftTender["method"],
  amount: string,
  reference: null | string = null,
): DraftTender => ({
  amount,
  id: id(Math.floor(Math.random() * 1e9)),
  method,
  reference,
});

describe("the basket", () => {
  it("counts a repeated item up, and takes a line out at nothing", async () => {
    const db = await shopDb();
    const milo = await item(db, "milo");
    let draft = addItem(addItem(emptyDraft(), milo), milo);
    draft = addItem(draft, await item(db, "rice"));
    expect(draft.lines.map((line) => [line.name, line.count])).toEqual([
      ["Milo 400g", "2000"],
      ["Rice", "1000"],
    ]);
    expect(draftTotals(draft).total).toBe(2105n);

    const [first] = draft.lines;
    draft = changeLine(draft, first?.id ?? "", { count: "0" });
    expect(draft.lines.map((line) => line.name)).toEqual(["Rice"]);
  });

  it("keeps every tap, however fast they come", async () => {
    const db = await shopDb();
    const milo = await item(db, "milo");
    await Promise.all(
      Array.from({ length: 6 }, () =>
        updateDraft(db, (draft) => addItem(draft, milo)),
      ),
    );
    expect((await readDraft(db)).lines.map((line) => line.count)).toEqual([
      "6000",
    ]);
  });

  it("sells by another unit and by a part of one, rounded once per line", async () => {
    const db = await shopDb();
    let draft = addItem(emptyDraft(), await item(db, "milo"));
    const carton = (await unitsOf(db, id(1))).find(
      (unit) => unit.unit === "carton",
    );
    if (!carton) throw new Error("no carton");
    draft = changeLine(draft, draft.lines[0]?.id ?? "", { soldAs: carton });
    expect(draft.lines[0]).toMatchObject({
      factor: "24000",
      unit: "carton",
      unitPrice: "10000",
    });
    draft = addItem(draft, await item(db, "rice"));
    // 0.335 kg at 12.05 is 4.036..., which is 4.04.
    draft = changeLine(draft, draft.lines[1]?.id ?? "", { count: "335" });
    expect(draftTotals(draft)).toMatchObject({
      subtotal: 10404n,
      total: 10404n,
    });
  });

  it("shares a whole-basket discount over the lines to the pesewa", async () => {
    const db = await shopDb();
    let draft = addItem(emptyDraft(), await item(db, "milo"));
    draft = addItem(draft, await item(db, "rice"));
    draft = changeLine(draft, draft.lines[0]?.id ?? "", { discount: "50" });
    draft = { ...draft, discount: "100" };
    const totals = draftTotals(draft);
    // 4.50 less 0.50 is 4.00; with 12.05 that is 16.05, less 1.00.
    expect(totals.total).toBe(1505n);
    expect(totals.discount).toBe(150n);
    expect(Money.sum(totals.lines.map((line) => line.total))).toBe(1505n);
    expect(totals.lines.map((line) => line.discount)).toEqual([75n, 75n]);
  });

  it("never takes off more than a line or the basket is worth", async () => {
    const db = await shopDb();
    let draft = addItem(emptyDraft(), await item(db, "milo"));
    draft = changeLine(draft, draft.lines[0]?.id ?? "", { discount: "9999" });
    expect(draft.lines[0]?.discount).toBe("450");
    draft = changeLine(draft, draft.lines[0]?.id ?? "", { discount: "0" });
    expect(draftTotals({ ...draft, discount: "9999" }).total).toBe(0n);
  });

  it("asks for a manager only past the seller's limit", async () => {
    const db = await shopDb();
    let draft = addItem(emptyDraft(), await item(db, "rice"));
    const line = draft.lines[0]?.id ?? "";
    // 5% of 12.05 is 60.25 pesewas.
    draft = changeLine(draft, line, { discount: "60" });
    expect(
      approvalNeeded(draft, { permissions: usualAccess("CASHIER") }, 500),
    ).toBe(false);
    draft = changeLine(draft, line, { discount: "61" });
    expect(
      approvalNeeded(draft, { permissions: usualAccess("CASHIER") }, 500),
    ).toBe(true);
    expect(
      approvalNeeded(draft, { permissions: usualAccess("MANAGER") }, 500),
    ).toBe(false);
    // An approval is for the basket as it was: a change ends it.
  });

  it("survives the app being closed", async () => {
    const db = await shopDb();
    expect(await readDraft(db)).toEqual(emptyDraft());
    const draft = addItem(emptyDraft(), await item(db, "milo"));
    await writeDraft(db, draft);
    expect(await readDraft(db)).toEqual(draft);
  });
});

describe("stock past its date", () => {
  it("is asked of the server for what the basket would take, in base units", async () => {
    const db = await shopDb();
    let draft = addItem(emptyDraft(), await item(db, "rice"));
    draft = addItem(draft, await barcoded(db, "6001234567890"));
    draft = addItem(draft, await barcoded(db, "6001234567890"));
    await writeDraft(db, draft);
    const asked: unknown[] = [];
    const names = await expiredInDraft(db, {
      request: (method, path, body) => {
        asked.push([method, path, body]);
        return Promise.resolve({ expired: [id(1)] });
      },
    });
    // Two cartons of 24 are 48 pieces; a kilo of rice is a kilo.
    expect(asked).toEqual([
      [
        "POST",
        "/sales/expiry-check",
        {
          lines: [
            { quantity: "1000", variantId: id(2) },
            { quantity: "48000", variantId: id(1) },
          ],
        },
      ],
    ]);
    expect(names).toEqual(["Milo 400g"]);
  });

  it("asks nothing for a quick sale or an empty basket", async () => {
    const db = await shopDb();
    const never = {
      request: () => Promise.reject(new Error("must not be asked")),
    };
    expect(await expiredInDraft(db, never)).toEqual([]);
    await writeDraft(db, {
      ...emptyDraft(),
      amount: "5000",
      kind: "AMOUNT_ONLY",
    });
    expect(await expiredInDraft(db, never)).toEqual([]);
  });
});

describe("paying", () => {
  it("gives change from cash and says what is still due", () => {
    expect(cashGiven(Money.of(2000n), Money.of(1505n))).toEqual({
      change: 495n,
      taken: 1505n,
    });
    expect(cashGiven(Money.of(1000n), Money.of(1505n))).toEqual({
      change: 0n,
      taken: 1000n,
    });
    expect(stillDue(Money.of(1505n), [tender("CASH", "1000")])).toBe(505n);
  });
});

describe("completing a sale", () => {
  it("saves the sale and one version 2 operation the server's own check passes", async () => {
    const db = await shopDb();
    const ama = await addCustomer(db, { name: "Ama", phone: "0241234567" }, at);
    let draft = addItem(emptyDraft(), await barcoded(db, "6001234567890"));
    draft = addItem(draft, await item(db, "rice"));
    draft = { ...draft, customerId: ama.id, discount: "205" };
    await writeDraft(db, draft);

    const sale = await completeSale(
      db,
      "K7",
      [
        tender("CASH", "5000"),
        tender("EXTERNAL", "4000", "  MoMo 024 123 4567 "),
        tender("CREDIT", "2000"),
      ],
      at,
    );
    expect(sale).toMatchObject({
      number: "K7-000001",
      sync: "waiting",
      total: "11000",
    });
    expect(sale.receiptToken).toMatch(/^[0-9A-Za-z]{22}$/);

    const op = zSyncOp.parse((await queuedOps(db))[1]);
    expect(op).toMatchObject({ schemaVersion: 2, type: "sale.record" });
    const record = zSaleRecord2.parse(op.payload);
    expect(checkSaleRecord2(record)).toBeNull();
    expect(record).toMatchObject({
      customerId: ama.id,
      kind: "BASKET",
      receiptToken: sale.receiptToken,
      total: 11000n,
    });
    expect(record.lines.map((line) => [line.name, line.unitId])).toEqual([
      ["Milo 400g, carton", id(12)],
      ["Rice, kg", id(21)],
    ]);
    expect(record.tenders[1]?.reference).toBe("MoMo 024 123 4567");

    // The draft is gone, and the stock on screen is less what was sold:
    // a carton is 24 pieces.
    expect(await readDraft(db)).toEqual(emptyDraft());
    expect((await item(db, "milo")).onHand).toBe("24000");
    expect((await recentItems(db)).map((row) => row.unit)).toEqual([
      "kg",
      "carton",
    ]);
    expect(await saleDetail(db, sale.id)).toMatchObject({
      customer: "Ama",
      record: { number: "K7-000001" },
    });

    // The server knew this customer under another id: the sale follows.
    await settleCustomer(db, ama.id, { mergedInto: id(77), refused: false });
    expect(
      await db.get("SELECT customer_id FROM sales WHERE id = ?", [sale.id]),
    ).toEqual({ customer_id: id(77) });
  });

  it("records an amount alone, with what it was for", async () => {
    const db = await shopDb();
    await writeDraft(db, {
      ...emptyDraft(),
      amount: "2500",
      kind: "AMOUNT_ONLY",
      note: "  Phone  repair ",
    });
    const sale = await completeSale(db, "K7", [tender("CASH", "2500")], at);
    const detail = await saleDetail(db, sale.id);
    expect(detail?.record).toMatchObject({
      kind: "AMOUNT_ONLY",
      lines: [],
      total: "2500",
    });
    expect(zSaleRecord2.parse(detail?.record).note).toBe("Phone repair");
    // Nothing left stock.
    expect((await item(db, "milo")).onHand).toBe("48000");
  });

  it("saves nothing when the sale does not add up", async () => {
    const db = await shopDb();
    const draft = addItem(emptyDraft(), await item(db, "milo"));
    await writeDraft(db, draft);
    await expect(
      completeSale(db, "K7", [tender("CASH", "400")], at),
    ).rejects.toThrow("AMOUNT_MISMATCH");
    await expect(
      completeSale(db, "K7", [tender("CREDIT", "450")], at),
    ).rejects.toThrow("CUSTOMER_REQUIRED");
    await writeDraft(db, emptyDraft());
    await expect(completeSale(db, "K7", [], at)).rejects.toThrow();
    expect(await listSales(db)).toEqual([]);
    expect(await queuedOps(db)).toEqual([]);
  });
});

describe("a counter that charges tax", () => {
  const RULES = [
    { id: id(71), name: "VAT", rateBp: 1500 },
    { id: id(72), name: "GETFund Levy", rateBp: 250 },
    { id: id(73), name: "NHIL", rateBp: 250 },
  ].map((rule) => ({
    ...rule,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
  }));
  const VAT = {
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    id: id(71),
    name: "VAT",
    rateBp: 1500,
  };
  /** The tax a sync brings: the default category at 20%, and one that is exempt. */
  const phoneTax = (inclusive: boolean): PhoneTax => ({
    categories: [
      { id: id(81), isDefault: true, rules: RULES },
      { id: id(82), isDefault: false, rules: [] },
    ],
    enabled: true,
    inclusive,
  });
  const withTax = async (db: Db, inclusive: boolean) => {
    await setMeta(db, TAX, JSON.stringify(phoneTax(inclusive)));
    return db;
  };

  it("adds the tax on top of the basket where prices do not hold it", async () => {
    const db = await withTax(await shopDb(), false);
    // 2 Milo at GHS 4.50: GHS 9.00, and 20% on top is GHS 1.80.
    const draft = addItem(
      addItem(emptyDraft(), await item(db, "milo")),
      await item(db, "milo"),
    );
    const totals = draftTotals(draft, await readTax(db), at);
    expect(totals).toMatchObject({
      subtotal: 900n,
      tax: 180n,
      taxInclusive: false,
      total: 1080n,
    });
    expect(
      totals.lines[0]?.taxParts.map((part) => [part.name, part.amount]),
    ).toEqual([
      ["VAT", 135n],
      ["GETFund Levy", 23n],
      ["NHIL", 22n],
    ]);
  });

  it("finds the tax inside the prices where they hold it, and none on an exempt product", async () => {
    const db = await withTax(await shopDb(), true);
    await db.run("UPDATE products SET tax_category_id = ? WHERE id = ?", [
      id(82),
      id(2),
    ]);
    const draft = addItem(
      addItem(emptyDraft(), await item(db, "milo")),
      await item(db, "rice"),
    );
    const totals = draftTotals(draft, await readTax(db), at);
    // GHS 4.50 of Milo holds 75 pesewas; the rice, exempt, holds none.
    expect(totals).toMatchObject({
      tax: 75n,
      taxInclusive: true,
      total: 1655n,
    });
    expect(totals.lines.map((line) => line.taxParts.length)).toEqual([3, 0]);
  });

  it("charges by the rules in force on the day, and none before a sync has brought any", async () => {
    const db = await shopDb();
    const draft = addItem(emptyDraft(), await item(db, "milo"));
    expect(draftTotals(draft, await readTax(db), at).tax).toBe(0n);
    const dated: PhoneTax = {
      ...phoneTax(false),
      categories: [
        {
          id: id(81),
          isDefault: true,
          rules: [
            { ...VAT, effectiveTo: "2026-11-09" },
            { ...VAT, effectiveFrom: "2026-11-10", id: id(74), rateBp: 1750 },
          ],
        },
      ],
    };
    const on = (day: string) =>
      draftTotals(draft, dated, new Date(`${day}T09:30:00Z`)).tax;
    // GHS 4.50 at 15% the day before the change, at 17.5% from the day of it.
    expect([on("2026-11-09"), on("2026-11-10")]).toEqual([68n, 79n]);
  });

  it("sends a sale whose tax the server's own check passes, on random baskets (parity)", async () => {
    let seed = 20_261_111;
    const next = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % below;
    };
    for (let round = 0; round < 60; round++) {
      const inclusive = next(2) === 0;
      const db = await withTax(await shopDb(), inclusive);
      if (next(3) === 0)
        await db.run("UPDATE products SET tax_category_id = ? WHERE id = ?", [
          id(82),
          id(2),
        ]);
      let draft = emptyDraft();
      for (let add = 0; add < 1 + next(6); add++)
        draft = addItem(draft, await item(db, next(2) === 0 ? "milo" : "rice"));
      draft = { ...draft, discount: String(next(300)) };
      await writeDraft(db, draft);
      const totals = draftTotals(draft, await readTax(db), at);
      const sale = await completeSale(
        db,
        "K7",
        [tender("CASH", Money.toWire(totals.total))],
        at,
      );
      const [op] = await queuedOps(db);
      const record = zSaleRecord2.parse(op?.payload);
      expect(checkSaleRecord2(record)).toBeNull();
      expect(record.taxInclusive).toBe(inclusive);
      expect(sale.total).toBe(Money.toWire(totals.total));
      expect(
        record.lines.reduce(
          (sum, line) =>
            sum +
            line.taxParts.reduce((s, part) => s + BigInt(part.amount), 0n),
          0n,
        ),
      ).toBe(totals.tax);
    }
  });

  it("holds the tax of an amount alone inside the amount", async () => {
    const db = await withTax(await shopDb(), false);
    await writeDraft(db, {
      ...emptyDraft(),
      amount: "6000",
      kind: "AMOUNT_ONLY",
      note: "Paid at the door",
    });
    const totals = draftTotals(await readDraft(db), await readTax(db), at);
    expect(totals).toMatchObject({
      tax: 1000n,
      taxInclusive: true,
      total: 6000n,
    });
    await completeSale(db, "K7", [tender("CASH", "6000")], at);
    const [op] = await queuedOps(db);
    const record = zSaleRecord2.parse(op?.payload);
    expect(checkSaleRecord2(record)).toBeNull();
    expect(record.taxParts.map((part) => part.amount)).toEqual([
      "750",
      "125",
      "125",
    ]);
  });
});
