import { checkSaleRecord2, Money, zSaleRecord2, zSyncOp } from "@omari/core";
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
  saleDetail,
  stillDue,
  writeDraft,
  expiredInDraft,
} from "./counter";
import { addCustomer, settleCustomer } from "./customers";
import type { Db } from "./db/db";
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
    expect(approvalNeeded(draft, "CASHIER", 500)).toBe(false);
    draft = changeLine(draft, line, { discount: "61" });
    expect(approvalNeeded(draft, "CASHIER", 500)).toBe(true);
    expect(approvalNeeded(draft, "MANAGER", 500)).toBe(false);
    // An approval is for the basket as it was: a change ends it.
    draft = { ...draft, override: { by: "Adwoa", id: id(99) } };
    expect(addItem(draft, await item(db, "milo")).override).toBeNull();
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
