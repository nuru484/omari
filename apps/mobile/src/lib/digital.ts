import {
  checkDigitalSale,
  checkSaleRecord,
  type DigitalSaleRecordWire,
  Money,
  newId,
  type PayState,
  type SalePaymentView,
  taxPartToWire,
  zDigitalSale,
  zDigitalSaleRecord,
} from "@omari/core";
import { z } from "zod";

import type { Api } from "./api";
import {
  clearDraft,
  type DraftTender,
  draftTotals,
  readDraft,
  readTax,
  recordLines,
  stillDue,
} from "./counter";
import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";
import {
  type BasketItem,
  draftSale,
  type LocalSale,
  readSale,
  saveSale,
} from "./sales";
import { ACTIVE_STAFF } from "./staff";

const zCreated = z.object({ payToken: z.string().regex(/^[0-9A-Za-z]{22}$/) });
const zPayment = z.object({
  state: z.enum(["PAYABLE", "WAITING", "PAID", "FAILED", "EXPIRED"]),
});

/**
 * Creates a sale the customer pays by mobile money. It needs the server:
 * the sale is sent first and kept on this phone only once the server has
 * it, so there is never a QR for a sale that does not exist (design 7.10).
 * Throws the API's error when offline or refused, with nothing kept.
 */
export async function createDigitalSale(
  db: Db,
  api: Api,
  deviceCode: string,
  basket: readonly BasketItem[],
  now: Date = new Date(),
): Promise<LocalSale> {
  const record = await db.tx(() =>
    draftSale(db, deviceCode, basket, "QR", now),
  );
  // The same checks the server runs, before anything is sent.
  const mismatch = checkSaleRecord(zDigitalSale.parse(record));
  if (mismatch) throw new Error(mismatch);
  const { payToken } = zCreated.parse(
    await api.request("POST", "/sales/digital", record),
  );
  return db.tx(() => saveSale(db, record, now.toISOString(), { payToken }));
}

/**
 * Creates a sale the customer pays by mobile money from the basket being
 * made (design 7.9): any basket, with its discounts and customer, and with
 * whatever was already taken in cash or on credit beside the QR, which
 * pays the rest. It needs the server, which holds the stock and issues
 * what the customer pays with; the sale is kept on this phone only once
 * the server has it. Throws the API's error when offline or refused, with
 * nothing kept and the basket as it was.
 */
export async function createDigitalFromDraft(
  db: Db,
  api: Api,
  deviceCode: string,
  taken: readonly DraftTender[],
  options: { sellAnyway?: boolean } = {},
  now: Date = new Date(),
): Promise<LocalSale> {
  const { draft, record } = await db.tx(async () => {
    const draft = await readDraft(db);
    const totals = draftTotals(draft, await readTax(db), now);
    const basket = draft.kind === "BASKET";
    const rest = stillDue(totals.total, taken);
    // A number is used once even when its sale is refused: gaps are allowed.
    const counter = Number((await getMeta(db, "sale_counter")) ?? "0") + 1;
    await setMeta(db, "sale_counter", String(counter));
    const staffId = await getMeta(db, ACTIVE_STAFF);
    const record: DigitalSaleRecordWire = {
      customerId: draft.customerId,
      kind: draft.kind,
      lines: basket ? recordLines(draft, totals) : [],
      note: basket ? null : draft.note.trim() ? draft.note.trim() : null,
      number: `${deviceCode}-${String(counter).padStart(6, "0")}`,
      overrideId: null,
      saleId: newId(now.getTime()),
      sellAnyway: options.sellAnyway ?? false,
      ...(staffId ? { staffId } : {}),
      taxInclusive: totals.taxInclusive,
      taxParts: totals.taxParts.map(taxPartToWire),
      tenders: [
        ...taken.map((tender) => ({ ...tender })),
        {
          amount: Money.toWire(rest),
          id: newId(now.getTime()),
          method: "QR" as const,
          reference: null,
        },
      ],
      total: Money.toWire(totals.total),
    };
    return { draft, record };
  });
  // The same checks the server runs, before anything is sent.
  const mismatch = checkDigitalSale(zDigitalSaleRecord.parse(record));
  if (mismatch) throw new Error(mismatch);
  const { payToken } = zCreated.parse(
    await api.request("POST", "/sales/digital", record),
  );
  const occurredAt = now.toISOString();
  return db.tx(async () => {
    await db.run(
      "INSERT INTO sales (id, number, total, occurred_at, sync, pay_state, pay_token, staff_id, customer_id, record) VALUES (?, ?, ?, ?, 'synced', 'PAYABLE', ?, ?, ?, ?)",
      [
        record.saleId,
        record.number,
        record.total,
        occurredAt,
        payToken,
        record.staffId ?? null,
        draft.customerId,
        JSON.stringify(record),
      ],
    );
    // Its lines are remembered for what sold lately, but take nothing off
    // the shelf count here: the server holds the stock, and the next pull
    // brings the figure once the sale is paid.
    for (const line of record.lines)
      await db.run(
        "INSERT INTO sale_lines (id, sale_id, variant_id, unit_id, name, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          line.id,
          record.saleId,
          line.variantId,
          line.unitId,
          line.name,
          "0",
          line.unitPrice,
          line.lineTotal,
        ],
      );
    await clearDraft(db);
    const sale = await readSale(db, record.saleId);
    if (!sale) throw new Error("INTERNAL");
    return sale;
  });
}

const zView = z.object({
  amount: z.string(),
  business: z.string(),
  expiresAt: z.string().nullable().default(null),
  giveBack: z
    .array(
      z.object({
        amount: z.string(),
        method: z.enum(["CASH", "CREDIT", "EXTERNAL"]),
      }),
    )
    .default([]),
  items: z
    .array(
      z.object({ count: z.string(), lineTotal: z.string(), name: z.string() }),
    )
    .default([]),
  logoUrl: z.string().nullable().default(null),
  number: z.string(),
  paused: z.boolean().default(false),
  purpose: z.enum(["CREDIT_REPAYMENT", "SALE"]).default("SALE"),
  receiptPath: z.string().nullable().default(null),
  saleCode: z.string().nullable().default(null),
  saleTotal: z.string().default("0"),
  state: z.enum(["PAYABLE", "WAITING", "PAID", "FAILED", "EXPIRED"]),
  ussd: z
    .object({ dial: z.string(), shopCode: z.string() })
    .nullable()
    .default(null),
});

/**
 * Asks the server where a sale's payment stands, remembers the state, and
 * returns everything the waiting screen shows: the sale's code, when it
 * stops waiting, and what to hand back if it was not paid.
 */
export async function paymentView(
  db: Db,
  api: Api,
  saleId: string,
): Promise<SalePaymentView> {
  const view = zView.parse(
    await api.request("GET", `/sales/${saleId}/payment`),
  );
  await db.run("UPDATE sales SET pay_state = ? WHERE id = ?", [
    view.state,
    saleId,
  ]);
  return view;
}

/**
 * Gives up a sale that is waiting to be paid. Refused by the server while
 * a payment is in progress (ATTEMPT_IN_PROGRESS): the customer may be
 * approving it this second.
 */
export async function cancelDigitalSale(
  db: Db,
  api: Api,
  saleId: string,
): Promise<SalePaymentView> {
  await api.request("POST", `/sales/${saleId}/cancel`);
  return paymentView(db, api, saleId);
}

/** How long to wait before asking again: every 2 seconds for 2 minutes, then every 10 (design 7.11). */
export const pollDelay = (waitedMs: number): number =>
  waitedMs < 120_000 ? 2000 : 10_000;

/**
 * Asks the server where a sale's payment stands and remembers the answer.
 * Paid is only ever the server's word (UI-SPEC 3.4): nothing on the phone
 * can decide it.
 */
export async function checkPayment(
  db: Db,
  api: Api,
  saleId: string,
): Promise<PayState> {
  const { state } = zPayment.parse(
    await api.request("GET", `/sales/${saleId}/payment`),
  );
  await db.run("UPDATE sales SET pay_state = ? WHERE id = ?", [state, saleId]);
  return state;
}
