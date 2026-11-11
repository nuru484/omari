import {
  amountOnlyTax,
  lineWithTax,
  Money,
  sumTaxParts,
  type TaxPart,
  taxOf,
  taxPartToWire,
  type TaxPartWire,
  type TaxRate,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import type { Tx } from "../../platform/db";
import { taxInForce } from "../tax";

/*
 * The tax a sale carries (design 7.23). The phone works it out with the
 * rules it holds and sends each line's rates and shares; the record's own
 * check has already proved those agree with themselves. Here they are
 * kept as the snapshot of what was charged, and compared with the rules
 * in force that day: a sale charged by other rules still stands, because
 * the customer has paid it, and is flagged for someone to look at.
 */

type Json = Prisma.InputJsonValue;

export interface KeptTax {
  /** The part of the tax added on top of the price: none where prices hold it. */
  added: bigint;
  parts: Json | typeof Prisma.DbNull;
  tax: bigint;
}

const kept = (parts: readonly TaxPart[], tax: bigint, inclusive: boolean) => ({
  added: inclusive ? 0n : tax,
  parts:
    tax === 0n
      ? (null as unknown as typeof Prisma.DbNull)
      : (parts.map(taxPartToWire) as unknown as Json),
  tax,
});

/** Whether the rates a line was charged by are the ones in force for it. */
const same = (charged: readonly TaxPartWire[], inForce: readonly TaxRate[]) => {
  const key = (rate: { id: string; rateBp: number }) =>
    `${rate.id}:${String(rate.rateBp)}`;
  const want = new Set(inForce.map(key));
  return charged.length === want.size && charged.every((p) => want.has(key(p)));
};

/**
 * The tax of a sale as it was sent: for each line and for the sale, what
 * to keep, and whether it differs from the rules in force when it was
 * made. `nullValue` is what the caller writes where there is no tax.
 */
export async function saleTax(
  tx: Tx,
  businessId: string,
  occurredAt: Date,
  record: {
    kind: "AMOUNT_ONLY" | "BASKET";
    lines: readonly (Parameters<typeof lineWithTax>[0] & {
      id: string;
      variantId: string;
    })[];
    taxInclusive: boolean;
    taxParts: readonly TaxPartWire[];
    total: Money;
  },
  nullValue: typeof Prisma.DbNull,
): Promise<{
  differs: boolean;
  inclusive: boolean;
  lines: Map<string, KeptTax>;
  sale: KeptTax;
}> {
  const inForce = await taxInForce(
    tx,
    businessId,
    occurredAt,
    record.lines.map((line) => line.variantId),
  );
  const fix = (one: ReturnType<typeof kept>): KeptTax => ({
    ...one,
    parts: one.tax === 0n ? nullValue : one.parts,
  });
  if (record.kind === "AMOUNT_ONLY") {
    const tax = amountOnlyTax(record.total, record.taxParts);
    const parts = tax?.parts ?? [];
    return {
      differs: !same(record.taxParts, inForce.standard),
      inclusive: true,
      lines: new Map(),
      sale: fix(kept(parts, tax?.tax ?? 0n, true)),
    };
  }
  const lines = new Map<string, KeptTax>();
  const all: TaxPart[][] = [];
  let differs = false;
  let taxed = false;
  for (const line of record.lines) {
    const { tax } = lineWithTax(line, record.taxInclusive);
    lines.set(line.id, fix(kept(tax.parts, tax.tax, record.taxInclusive)));
    all.push(tax.parts);
    taxed ||= tax.tax > 0n;
    differs ||= !same(line.taxParts, inForce.ratesOf(line.variantId));
  }
  // How prices are set only matters where something was taxed.
  if (taxed && inForce.inclusive !== record.taxInclusive) differs = true;
  const parts = sumTaxParts(all);
  const total = parts.reduce((sum, part) => sum + part.amount, 0n);
  return {
    differs,
    inclusive: record.taxInclusive,
    lines,
    sale: fix(kept(parts, total, record.taxInclusive)),
  };
}

/**
 * The tax held in a sale the server prices itself: an amount a customer
 * typed at the shop's own code. It is charged by the default category's
 * rules in force now, and is always inside the amount.
 */
export async function amountTax(
  tx: Tx,
  businessId: string,
  amount: bigint,
  now: Date,
  nullValue: typeof Prisma.DbNull,
): Promise<KeptTax> {
  const inForce = await taxInForce(tx, businessId, now);
  const { parts, tax } = taxOf(Money.of(amount), inForce.standard, true);
  const one = kept(parts, tax, true);
  return { ...one, parts: tax === 0n ? nullValue : one.parts };
}
