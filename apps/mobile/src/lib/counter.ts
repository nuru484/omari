import {
  can,
  checkSaleRecord2,
  type CounterTender,
  type CustomerView,
  discountNeedsApproval,
  leftToPay,
  lineAmounts,
  type MemberRole,
  Money,
  newId,
  newToken,
  NO_PHONE_TAX,
  type OverrideGiven,
  type PhoneTax,
  Quantity,
  ratesFor,
  SALE_RECORD_VERSION,
  type SaleRecord2Wire,
  spreadDiscount,
  taxOf,
  type TaxPart,
  taxPartToWire,
  toBaseQuantity,
  zPhoneTax,
  zSaleRecord2,
} from "@omari/core";

import type { Api } from "./api";
import type { LocalItem } from "./catalogue-local";
import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";
import { type LocalSale, readSale } from "./sales";
import { ACTIVE_STAFF, activeStaff } from "./staff";

/*
 * The counter (design 7.9, 7.10): a basket sold by selling unit with
 * discounts, or an amount alone, paid by any mix of cash, credit and an
 * outside transfer. All of it works with no network, and the sale being
 * made is kept on the phone, so closing the app loses nothing.
 */

export interface DraftLine {
  /** How many of the unit, in thousandths. */
  count: string;
  /** Pesewas the seller took off this line. */
  discount: string;
  factor: string;
  id: string;
  name: string;
  /** What it is taxed under; null, or left out by a basket begun before tax, for the business's default. */
  taxCategoryId?: null | string;
  unit: string;
  unitId: string;
  unitPrice: string;
  variantId: string;
}

export interface SaleDraft {
  /** A quick sale's amount in pesewas. */
  amount: string;
  customerId: null | string;
  /** Pesewas off the whole basket, shared over its lines. */
  discount: string;
  /** Which of the two is being charged: the basket, or the amount alone. */
  kind: "AMOUNT_ONLY" | "BASKET";
  lines: DraftLine[];
  /** What a quick sale was for. */
  note: string;
  /** A manager's approval of this sale's discount, given by PIN. */
  override: null | { by: string; id: string };
}

export interface DraftTender {
  /** Pesewas. */
  amount: string;
  id: string;
  method: CounterTender;
  reference: null | string;
}

export const emptyDraft = (): SaleDraft => ({
  amount: "0",
  customerId: null,
  discount: "0",
  kind: "BASKET",
  lines: [],
  note: "",
  override: null,
});

const DRAFT = "sale_draft";
/** The most a seller may take off a line alone, as the business set it: kept by each pull. */
export const DISCOUNT_LIMIT = "discount_limit_bp";
/** How many days the phone may sell without reaching the server: kept by each pull. */
export const OFFLINE_WINDOW = "offline_window_days";
/** "1" while mobile money is paused across Omari, as of the last sync. */
export const PROVIDER_PAUSED = "provider_paused";
/** "1" while this business's plan is unpaid and suspended, as of the last sync. */
export const SUBSCRIPTION_SUSPENDED = "subscription_suspended";
/** The tax the business charges, as the last sync brought it. */
export const TAX = "tax";

/** The tax to charge with no network: none until a sync has brought some. */
export async function readTax(db: Db): Promise<PhoneTax> {
  const kept = await getMeta(db, TAX);
  if (!kept) return NO_PHONE_TAX;
  const parsed = zPhoneTax.safeParse(JSON.parse(kept));
  return parsed.success ? parsed.data : NO_PHONE_TAX;
}
/** When the phone last finished a whole sync. */
export const LAST_SYNC = "last_sync_at";

const DAY_MS = 24 * 60 * 60_000;

/**
 * Whether selling has stopped because the phone has been out of reach of
 * the server longer than the business allows (design 6.2). What it holds
 * is kept; one sync starts it selling again.
 */
export async function sellingStopped(
  db: Db,
  now: Date = new Date(),
): Promise<boolean> {
  const last = await getMeta(db, LAST_SYNC);
  if (!last) return false;
  const days = Number((await getMeta(db, OFFLINE_WINDOW)) ?? "7");
  return now.getTime() - new Date(last).getTime() > days * DAY_MS;
}

/** The sale being made on this phone, as it was left. */
export async function readDraft(db: Db): Promise<SaleDraft> {
  const kept = await getMeta(db, DRAFT);
  if (!kept) return emptyDraft();
  try {
    return { ...emptyDraft(), ...(JSON.parse(kept) as Partial<SaleDraft>) };
  } catch {
    return emptyDraft();
  }
}

export const writeDraft = (db: Db, draft: SaleDraft): Promise<void> =>
  setMeta(db, DRAFT, JSON.stringify(draft));

const lineOf = (item: LocalItem, id: string, count: string): DraftLine => ({
  count,
  discount: "0",
  factor: item.factor,
  id,
  name: item.name,
  taxCategoryId: item.taxCategoryId,
  unit: item.unit,
  unitId: item.unitId,
  unitPrice: item.price,
  variantId: item.variantId,
});

/** One more of an item: a unit already in the basket counts up, a new one joins the end. */
export function addItem(draft: SaleDraft, item: LocalItem): SaleDraft {
  const held = draft.lines.find((line) => line.unitId === item.unitId);
  // A change to the basket ends an approval given for what it was before.
  const next = { ...draft, kind: "BASKET" as const, override: null };
  if (!held)
    return { ...next, lines: [...draft.lines, lineOf(item, newId(), "1000")] };
  return {
    ...next,
    lines: draft.lines.map((line) =>
      line === held
        ? { ...line, count: (BigInt(line.count) + 1000n).toString() }
        : line,
    ),
  };
}

/**
 * Changes a line: its count, its discount, or the unit it is sold as. A
 * count of nothing takes the line out. A discount is never more than the
 * line is worth.
 */
export function changeLine(
  draft: SaleDraft,
  id: string,
  change: { count?: string; discount?: string; soldAs?: LocalItem },
): SaleDraft {
  const lines = draft.lines.flatMap((line) => {
    if (line.id !== id) return [line];
    const next = {
      ...(change.soldAs ? lineOf(change.soldAs, line.id, line.count) : line),
      ...(change.count === undefined ? {} : { count: change.count }),
    };
    if (BigInt(next.count) <= 0n) return [];
    const gross = Money.times(
      Money.fromWire(next.unitPrice),
      Quantity.fromWire(next.count),
    );
    const discount = BigInt(change.discount ?? line.discount);
    return [
      {
        ...next,
        discount: (discount > gross
          ? gross
          : discount < 0n
            ? 0n
            : discount
        ).toString(),
      },
    ];
  });
  return { ...draft, lines, override: null };
}

export interface DraftTotals {
  /** Everything taken off, in pesewas. */
  discount: Money;
  /**
   * Each line with its share of the whole-basket discount added to its own,
   * and its tax by rule. Its total is what the customer pays for it: with
   * the tax on top where the business's prices do not hold it.
   */
  lines: {
    discount: Money;
    gross: Money;
    id: string;
    taxParts: TaxPart[];
    total: Money;
  }[];
  subtotal: Money;
  /** The tax in the sale; nothing where the business charges none. */
  tax: Money;
  /** True when prices hold the tax; false when it is added on top. */
  taxInclusive: boolean;
  /** For a sale that is only an amount: the tax held in it, by rule. */
  taxParts: TaxPart[];
  total: Money;
}

/**
 * What the sale comes to. A discount on the whole basket is shared over the
 * lines to the pesewa, so the lines add up to the total on the phone and on
 * the server alike. One larger than the basket takes it to nothing.
 */
export function draftTotals(
  draft: SaleDraft,
  tax: PhoneTax = NO_PHONE_TAX,
  now: Date = new Date(),
): DraftTotals {
  const day = now.toISOString().slice(0, 10);
  if (draft.kind === "AMOUNT_ONLY") {
    const total = Money.fromWire(draft.amount);
    // An amount alone holds its tax inside it, by the default category's rules.
    const held = taxOf(total, ratesFor(tax, null, day), true);
    return {
      discount: Money.of(0n),
      lines: [],
      subtotal: total,
      tax: held.tax,
      taxInclusive: true,
      taxParts: held.parts,
      total,
    };
  }
  const own = draft.lines.map((line) => ({
    gross: Money.times(
      Money.fromWire(line.unitPrice),
      Quantity.fromWire(line.count),
    ),
    off: Money.fromWire(line.discount),
  }));
  const after = own.map(({ gross, off }) => Money.of(gross - off));
  const whole = Money.sum(after);
  const typed = BigInt(draft.discount);
  const shares = spreadDiscount(after, Money.of(typed > whole ? whole : typed));
  const lines = draft.lines.map((line, at) => {
    const gross = own[at]?.gross ?? Money.of(0n);
    const discount = Money.of((own[at]?.off ?? 0n) + (shares[at] ?? 0n));
    const net = Money.of(gross - discount);
    // Tax is worked out on what the line costs after every discount, by
    // the rules of its product's category in force today.
    const charged = taxOf(
      net,
      ratesFor(tax, line.taxCategoryId ?? null, day),
      tax.inclusive,
    );
    return {
      discount,
      gross,
      id: line.id,
      taxParts: charged.parts,
      total: Money.of(tax.inclusive ? net : net + charged.tax),
    };
  });
  return {
    discount: Money.sum(lines.map((line) => line.discount)),
    lines,
    subtotal: Money.sum(lines.map((line) => line.gross)),
    tax: Money.sum(
      lines.flatMap((line) => line.taxParts.map((part) => part.amount)),
    ),
    taxInclusive: tax.inclusive,
    taxParts: [],
    total: Money.sum(lines.map((line) => line.total)),
  };
}

/** Whether a manager must approve this sale's discount before the seller's role may give it (design 6.4). */
export const approvalNeeded = (
  draft: SaleDraft,
  role: MemberRole,
  limitBasisPoints: number,
): boolean =>
  draftTotals(draft).lines.some((line) =>
    discountNeedsApproval(role, line.gross, line.discount, limitBasisPoints),
  );

/**
 * Cash handed over against what is due: the sale takes no more than is due,
 * and the rest is change.
 */
export function cashGiven(
  received: Money,
  due: Money,
): { change: Money; taken: Money } {
  const taken = received > due ? due : received;
  return { change: Money.of(received - taken), taken };
}

/** What is still to pay after the tenders so far. */
export const stillDue = (total: Money, tenders: readonly DraftTender[]) =>
  leftToPay(
    total,
    tenders.map((tender) => ({ amount: Money.fromWire(tender.amount) })),
  );

/** "Milo 400g, carton": a line as the receipt names it. */
export const lineName = (line: { name: string; unit: string }): string =>
  `${line.name}, ${line.unit}`;

/** A basket's lines as a sale records them: each with its share of every discount. */
export const recordLines = (
  draft: SaleDraft,
  totals: DraftTotals = draftTotals(draft),
): SaleRecord2Wire["lines"] =>
  draft.lines.map((line, at) => ({
    count: line.count,
    discount: Money.toWire(totals.lines[at]?.discount ?? Money.of(0n)),
    factor: line.factor,
    id: line.id,
    lineTotal: Money.toWire(totals.lines[at]?.total ?? Money.of(0n)),
    name: lineName(line),
    taxParts: (totals.lines[at]?.taxParts ?? []).map(taxPartToWire),
    unitId: line.unitId,
    unitPrice: line.unitPrice,
    variantId: line.variantId,
  }));

/**
 * Completes the sale on this phone, online or not (design 7.10): the sale,
 * its lines and the operation that carries it to the server are saved
 * together, with the same checks the server runs, and the draft is cleared.
 * The receipt's token is made here, so its link can be shared at once.
 * Throws the code of what is wrong; nothing is saved then.
 */
export async function completeSale(
  db: Db,
  deviceCode: string,
  tenders: readonly DraftTender[],
  now: Date = new Date(),
): Promise<LocalSale> {
  return db.tx(async () => {
    if (await sellingStopped(db, now))
      throw new Error("OFFLINE_WINDOW_EXCEEDED");
    const draft = await readDraft(db);
    const totals = draftTotals(draft, await readTax(db), now);
    const basket = draft.kind === "BASKET";
    const counter = Number((await getMeta(db, "sale_counter")) ?? "0") + 1;
    await setMeta(db, "sale_counter", String(counter));
    const staffId = await getMeta(db, ACTIVE_STAFF);
    const record: SaleRecord2Wire = {
      customerId: draft.customerId,
      kind: draft.kind,
      lines: basket ? recordLines(draft, totals) : [],
      note: basket ? null : draft.note.trim() || null,
      number: `${deviceCode}-${String(counter).padStart(6, "0")}`,
      overrideId: draft.override?.id ?? null,
      receiptToken: newToken(),
      saleId: newId(now.getTime()),
      ...(staffId ? { staffId } : {}),
      taxInclusive: totals.taxInclusive,
      taxParts: totals.taxParts.map(taxPartToWire),
      tenders: tenders.map((tender) => ({
        ...tender,
        reference: tender.reference?.trim() ? tender.reference.trim() : null,
      })),
      total: Money.toWire(totals.total),
    };
    const parsed = zSaleRecord2.parse(record);
    const wrong = checkSaleRecord2(parsed);
    if (wrong) throw new Error(wrong);
    const occurredAt = now.toISOString();
    await db.run(
      "INSERT INTO sales (id, number, total, occurred_at, sync, staff_id, customer_id, receipt_token, record) VALUES (?, ?, ?, ?, 'waiting', ?, ?, ?, ?)",
      [
        record.saleId,
        record.number,
        record.total,
        occurredAt,
        staffId,
        record.customerId,
        record.receiptToken ?? null,
        JSON.stringify(record),
      ],
    );
    for (const line of parsed.lines)
      await db.run(
        "INSERT INTO sale_lines (id, sale_id, variant_id, unit_id, name, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          line.id,
          record.saleId,
          line.variantId,
          line.unitId,
          line.name,
          // What leaves stock, in the base unit: the counter's stock figure
          // takes it off until the server has the sale.
          Quantity.toWire(lineAmounts(line).baseQuantity),
          Money.toWire(line.unitPrice),
          Money.toWire(line.lineTotal),
        ],
      );
    await db.run(
      "INSERT INTO ops (op_id, type, schema_version, occurred_at, payload) VALUES (?, 'sale.record', ?, ?, ?)",
      [
        newId(now.getTime()),
        SALE_RECORD_VERSION,
        occurredAt,
        JSON.stringify(record),
      ],
    );
    await db.run("DELETE FROM meta WHERE key = ?", [DRAFT]);
    const sale = await readSale(db, record.saleId);
    if (!sale) throw new Error("INTERNAL");
    return sale;
  });
}

/** Applies a change to the sale being made, and keeps it. */
export async function updateDraft(
  db: Db,
  change: (draft: SaleDraft) => SaleDraft,
): Promise<SaleDraft> {
  const next = change(await readDraft(db));
  await writeDraft(db, next);
  return next;
}

/** What was typed as cedis, in pesewas: null when it does not read as an amount. */
export function typedMoney(text: string): Money | null {
  try {
    const amount = Money.parse(text.trim());
    return amount < 0n ? null : amount;
  } catch {
    return null;
  }
}

/** What was typed as a count, in thousandths: null when it does not read as one. */
export function typedCount(text: string): null | Quantity {
  try {
    const count = Quantity.parse(text.trim());
    return count < 0n ? null : count;
  } catch {
    return null;
  }
}

export interface Counter {
  customer: CustomerView | null;
  draft: SaleDraft;
  /** Whether this sale's discount is over what the seller may give alone. */
  needsApproval: boolean;
  /** Who is selling, as the phone knows them. */
  seller: null | string;
  /** Whoever is selling may approve what a cashier cannot do alone. */
  mayApprove: boolean;
  /** Mobile money was paused across Omari when this phone last synced. */
  momoPaused: boolean;
  /** Selling has stopped until the phone reaches the server again. */
  stopped: boolean;
  /** Mobile money is off for this business, as of the last sync: its plan is unpaid. */
  suspended: boolean;
  totals: DraftTotals;
}

/** Everything a counter screen shows of the sale being made, in one read. */
export async function readCounter(db: Db): Promise<Counter> {
  const draft = await readDraft(db);
  const [staff, limit, customer] = await Promise.all([
    activeStaff(db),
    getMeta(db, DISCOUNT_LIMIT),
    draft.customerId
      ? db.get<CustomerView>(
          "SELECT id, name, phone FROM customers WHERE id = ?",
          [draft.customerId],
        )
      : undefined,
  ]);
  return {
    customer: customer ?? null,
    draft,
    // Before anyone has unlocked the phone the server takes the person
    // signed in, and decides for itself.
    needsApproval: staff
      ? approvalNeeded(draft, staff.role, Number(limit ?? "500"))
      : false,
    mayApprove: staff ? can(staff.role, "sale.approve_override") : false,
    momoPaused: (await getMeta(db, PROVIDER_PAUSED)) === "1",
    seller: staff?.name ?? null,
    stopped: await sellingStopped(db),
    suspended: (await getMeta(db, SUBSCRIPTION_SUSPENDED)) === "1",
    totals: draftTotals(draft, await readTax(db)),
  };
}

/** Empties the sale being made. */
export const clearDraft = (db: Db): Promise<void> =>
  writeDraft(db, emptyDraft());

/**
 * What in the basket would be sold past its date if it were sold now: the
 * names of those lines (design 7.6). Asked of the server, which knows the
 * batches, so it needs the network; offline the sale goes on and the server
 * says so afterwards. Empty for a quick sale and for an empty basket.
 */
export async function expiredInDraft(db: Db, api: Api): Promise<string[]> {
  const draft = await readDraft(db);
  if (draft.kind !== "BASKET" || draft.lines.length === 0) return [];
  const { expired } = (await api.request("POST", "/sales/expiry-check", {
    lines: draft.lines.map((line) => ({
      quantity: Quantity.toWire(
        toBaseQuantity(
          Quantity.fromWire(line.count),
          Quantity.fromWire(line.factor),
        ),
      ),
      variantId: line.variantId,
    })),
  })) as { expired: string[] };
  return [
    ...new Set(
      draft.lines
        .filter((line) => expired.includes(line.variantId))
        .map((line) => line.name),
    ),
  ];
}

/**
 * Asks the server to approve a discount with a manager's PIN (design 6.4).
 * Needs the network. Throws the API's error: FORBIDDEN for a PIN that is
 * no manager's here, RATE_LIMITED after too many tries.
 */
export async function askOverride(
  db: Db,
  api: Api,
  pin: string,
): Promise<OverrideGiven> {
  const staffId = await getMeta(db, ACTIVE_STAFF);
  return (await api.request("POST", "/sales/overrides", {
    pin,
    ...(staffId ? { staffId } : {}),
  })) as OverrideGiven;
}

/** A sale this phone made, whole: what was sold, how it was paid and for whom. */
export async function saleDetail(
  db: Db,
  id: string,
): Promise<null | {
  customer: null | string;
  record: null | SaleRecord2Wire;
  sale: LocalSale;
}> {
  const sale = await readSale(db, id);
  if (!sale) return null;
  const row = await db.get<{ customer: null | string; record: null | string }>(
    "SELECT s.record, c.name AS customer FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.id = ?",
    [id],
  );
  return {
    customer: row?.customer ?? null,
    record: row?.record ? (JSON.parse(row.record) as SaleRecord2Wire) : null,
    sale,
  };
}
