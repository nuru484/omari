import { Money, Quantity } from "./amounts";
import { AppError, type ErrorCode } from "./errors";
import { type Access, can } from "./staff";
import { toBaseQuantity } from "./stock";

/*
 * The arithmetic and the rules of a sale (design 6.6, 7.9). The phone and
 * the server both run this file, so the total a cashier saw is the total
 * the server records: to the pesewa, on every engine.
 */

export const SALE_STATUSES = [
  "AWAITING_PAYMENT",
  "COMPLETED",
  "EXPIRED",
  "CANCELLED",
] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

/**
 * Every move a sale may make (design 4.6). A sale paid wholly by cash,
 * credit or an outside transfer is created COMPLETED. An expired sale
 * completes only when a late payment is resolved in its favour.
 */
export const SALE_TRANSITIONS: Record<SaleStatus, readonly SaleStatus[]> = {
  AWAITING_PAYMENT: ["COMPLETED", "EXPIRED", "CANCELLED"],
  CANCELLED: [],
  COMPLETED: [],
  EXPIRED: ["COMPLETED"],
};
export const canSaleMove = (from: SaleStatus, to: SaleStatus): boolean =>
  SALE_TRANSITIONS[from].includes(to);

export const TENDER_METHODS = [
  "CASH",
  "CREDIT",
  "QR",
  "USSD",
  "EXTERNAL",
] as const;
export type TenderMethod = (typeof TENDER_METHODS)[number];

export const TENDER_STATUSES = ["PENDING", "CONFIRMED", "ABANDONED"] as const;
export type TenderStatus = (typeof TENDER_STATUSES)[number];

/** A tender waits, then is confirmed or given up, and never moves again. */
export const TENDER_TRANSITIONS: Record<TenderStatus, readonly TenderStatus[]> =
  {
    ABANDONED: [],
    CONFIRMED: [],
    PENDING: ["CONFIRMED", "ABANDONED"],
  };
export const canTenderMove = (from: TenderStatus, to: TenderStatus): boolean =>
  TENDER_TRANSITIONS[from].includes(to);

/** Paid through the provider, so the provider can say it happened. */
export const isDigital = (method: TenderMethod): boolean =>
  method === "QR" || method === "USSD";

/**
 * What stands behind a tender (INV-9): only money that came through the
 * provider is verified by it. Cash, credit and an outside transfer are the
 * merchant's word, and can never become anything else.
 */
export const evidenceOf = (
  method: TenderMethod,
): "MERCHANT_REPORTED" | "PROVIDER_VERIFIED" =>
  isDigital(method) ? "PROVIDER_VERIFIED" : "MERCHANT_REPORTED";

/** A digital tender waits for the provider; any other is taken at the counter. */
export const firstTenderStatus = (method: TenderMethod): TenderStatus =>
  isDigital(method) ? "PENDING" : "CONFIRMED";

/** One line of a basket: so many of a selling unit at a price, less a discount. */
export interface LineInput {
  /** How many of the selling unit, in thousandths. */
  count: Quantity;
  /** Pesewas off the whole line. */
  discount: Money;
  /** Thousandths of the base unit one selling unit holds. */
  factor: Quantity;
  /** Pesewas for one of the selling unit. */
  unitPrice: Money;
}

export interface LineAmounts {
  /** What leaves stock, in thousandths of the base unit. */
  baseQuantity: Quantity;
  discount: Money;
  /** Price times count, rounded half up to the pesewa. */
  gross: Money;
  /** Gross less the discount. */
  net: Money;
  /** No tax rules yet (build plan 5.5): always nothing. */
  tax: Money;
  /** What the customer pays for the line. */
  total: Money;
}

const refuse = (why: string): never => {
  throw new AppError("AMOUNT_MISMATCH", why);
};

/** A line's amounts. Rounding happens here, once, and nowhere after. */
export function lineAmounts(line: LineInput): LineAmounts {
  if (line.count <= 0n) refuse("a line sells more than nothing");
  if (line.unitPrice < 0n) refuse("a price is not below zero");
  const gross = Money.times(line.unitPrice, line.count);
  if (line.discount < 0n || line.discount > gross)
    refuse("a discount is between nothing and the line");
  const net = Money.of(gross - line.discount);
  const tax = Money.of(0n);
  return {
    baseQuantity: toBaseQuantity(line.count, line.factor),
    discount: line.discount,
    gross,
    net,
    tax,
    total: Money.of(net + tax),
  };
}

export interface SaleAmounts {
  discount: Money;
  lines: LineAmounts[];
  /** The lines before any discount. */
  subtotal: Money;
  tax: Money;
  /** The sum of the rounded lines, so no two engines can disagree. */
  total: Money;
}

/** A basket's amounts: every line, and their sums. */
export function saleAmounts(lines: readonly LineInput[]): SaleAmounts {
  const worked = lines.map(lineAmounts);
  const sum = (pick: (line: LineAmounts) => Money) =>
    Money.sum(worked.map(pick));
  return {
    discount: sum((line) => line.discount),
    lines: worked,
    subtotal: sum((line) => line.gross),
    tax: sum((line) => line.tax),
    total: sum((line) => line.total),
  };
}

/** A share of an amount in hundredths of a percent, rounded half up: 750 is 7.5%. */
export function percentOf(amount: Money, basisPoints: number): Money {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000)
    refuse("a percentage is between 0 and 100");
  return Money.of((amount * BigInt(basisPoints) + 5000n) / 10_000n);
}

/**
 * Shares one discount over the lines of a basket in proportion to each
 * line, to the pesewa: the shares add up to the discount exactly, and no
 * line is given more than it is worth. The pesewas left by rounding go to
 * the lines that lost most, largest first.
 */
export function spreadDiscount(
  grosses: readonly Money[],
  discount: Money,
): Money[] {
  const whole = Money.sum(grosses);
  if (discount < 0n || discount > whole)
    refuse("a discount is between nothing and the basket");
  if (whole === 0n) return grosses.map(() => Money.of(0n));
  const shares = grosses.map((gross) => (gross * discount) / whole);
  let left = discount - shares.reduce((a, b) => a + b, 0n);
  const order = grosses
    .map((gross, at) => ({ at, lost: (gross * discount) % whole }))
    .sort((a, b) =>
      a.lost === b.lost ? a.at - b.at : a.lost > b.lost ? -1 : 1,
    );
  for (const { at } of order) {
    if (left === 0n) break;
    shares[at] = (shares[at] ?? 0n) + 1n;
    left -= 1n;
  }
  return shares.map(Money.of);
}

/**
 * Whether a discount needs a manager (design 6.4): a role that may give any
 * discount never does; one that discounts within a limit does once the
 * discount is a larger share of the line than the business allows.
 */
export function discountNeedsApproval(
  who: Access,
  gross: Money,
  discount: Money,
  limitBasisPoints: number,
): boolean {
  if (discount === 0n) return false;
  if (can(who, "sale.discount_any")) return false;
  if (!can(who, "sale.discount_within_limit")) return true;
  return discount * 10_000n > gross * BigInt(limitBasisPoints);
}

/**
 * Whether the tenders pay for the sale (design 7.9): each is more than
 * nothing, together they are the total exactly, at most one is digital, and
 * credit names a customer. A sale that comes to nothing has no tenders.
 */
export function checkTenders(
  total: Money,
  tenders: readonly { amount: Money; method: TenderMethod }[],
  hasCustomer: boolean,
): ErrorCode | null {
  if (tenders.some((tender) => tender.amount <= 0n)) return "AMOUNT_MISMATCH";
  if (Money.sum(tenders.map((tender) => tender.amount)) !== total)
    return "AMOUNT_MISMATCH";
  if (tenders.filter((tender) => isDigital(tender.method)).length > 1)
    return "VALIDATION_FAILED";
  if (!hasCustomer && tenders.some((tender) => tender.method === "CREDIT"))
    return "CUSTOMER_REQUIRED";
  return null;
}

/** What is still to pay once some tenders are in: never below nothing. */
export const leftToPay = (
  total: Money,
  tenders: readonly { amount: Money }[],
): Money => {
  const left = total - Money.sum(tenders.map((tender) => tender.amount));
  return Money.of(left > 0n ? left : 0n);
};

/** "3 carton", "0.5 kg": a count beside its unit, for a receipt line. */
export const countWords = (count: Quantity, unit: string): string =>
  `${Quantity.format(count)} ${unit}`;

/**
 * What a customer handed over against what is due. A sale takes no more than
 * is due, and whatever is short is theirs to pay later: change is given at
 * the counter and is nothing the sale has to hold.
 */
export function paidNow(
  received: Money,
  due: Money,
): { onCredit: Money; taken: Money } {
  const taken = received > due ? due : received;
  return { onCredit: Money.of(due - taken), taken };
}
