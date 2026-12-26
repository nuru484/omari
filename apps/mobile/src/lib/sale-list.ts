import {
  methodWord,
  Money,
  type PayState,
  type SaleRow,
  type SaleStatus,
  type TenderMethod,
} from "@omari/core";

import { formatDate, formatTime } from "./format";
import type { LocalSale } from "./sales";

/** A sale as a line of a list, whether this phone made it or the shop did. */
export interface ListedSale {
  at: Date;
  detail: string;
  id: string;
  /** Still being paid: it opens on its payment. */
  open: boolean;
  /** Whether its money is in: an unpaid or cancelled sale adds nothing to a day. */
  paid: boolean;
  status: string;
  title: string;
  tone: "bad" | "good" | "plain" | "wait";
  total: Money;
}

/** "Milo 400g, piece" and three more: "Milo 400g and 3 more". */
export function soldWords(items: LocalSale["items"] | undefined): string {
  if (!items) return "Quick sale";
  const first = items.first.replace(/, piece$/, "");
  return items.more > 0 ? `${first} and ${String(items.more)} more` : first;
}

const paidBy = (methods: readonly TenderMethod[]): string =>
  methods.length === 0
    ? "Recorded"
    : methods.length > 1
      ? "Split"
      : methods[0] === "QR" || methods[0] === "USSD"
        ? "Mobile money"
        : methods[0] === "EXTERNAL"
          ? "Transfer"
          : methodWord(methods[0] ?? "CASH");

const PAYING: Record<PayState, [string, ListedSale["tone"]]> = {
  EXPIRED: ["Not paid", "bad"],
  FAILED: ["Failed", "bad"],
  PAID: ["Mobile money", "good"],
  PAYABLE: ["Waiting", "wait"],
  WAITING: ["Waiting", "wait"],
};

export function fromPhone(sale: LocalSale): ListedSale {
  const at = new Date(sale.occurredAt);
  const [status, tone]: [string, ListedSale["tone"]] =
    sale.sync === "rejected"
      ? ["Needs attention", "bad"]
      : sale.sync === "held"
        ? ["With a manager", "wait"]
        : sale.payState
          ? PAYING[sale.payState]
          : sale.sync === "waiting"
            ? ["Not synced", "wait"]
            : [paidBy(sale.methods), "plain"];
  return {
    at,
    detail: `${formatTime(at)}, ${sale.number}`,
    id: sale.id,
    open: sale.payState !== null && sale.payState !== "PAID",
    paid: sale.payState === null || sale.payState === "PAID",
    status,
    title: soldWords(sale.items),
    tone,
    total: Money.fromWire(sale.total),
  };
}

const ENDED: Partial<Record<SaleStatus, [string, ListedSale["tone"]]>> = {
  AWAITING_PAYMENT: ["Waiting", "wait"],
  CANCELLED: ["Cancelled", "bad"],
  EXPIRED: ["Not paid", "bad"],
};

export function fromShop(sale: SaleRow): ListedSale {
  const at = new Date(sale.occurredAt);
  const mobile = sale.methods.some((one) => one === "QR" || one === "USSD");
  const [status, tone] = ENDED[sale.status] ?? [
    paidBy(sale.methods),
    mobile ? ("good" as const) : ("plain" as const),
  ];
  return {
    at,
    detail: `${formatTime(at)}, ${sale.seller ?? sale.number}`,
    id: sale.id,
    open: false,
    paid: ENDED[sale.status] === undefined,
    status,
    title: soldWords(sale.items),
    tone,
    total: Money.fromWire(sale.total),
  };
}

/**
 * The shop's list with this phone's own word where it knows better: a sale
 * the server does not have yet, or one still being paid on this phone.
 */
export function merged(
  phone: readonly LocalSale[],
  shop: readonly SaleRow[],
): ListedSale[] {
  const known = new Set(shop.map((sale) => sale.id));
  const mine = phone.filter(
    (sale) => sale.sync !== "synced" || !known.has(sale.id),
  );
  const own = new Set(mine.map((sale) => sale.id));
  return [
    ...mine.map(fromPhone),
    ...shop.filter((sale) => !own.has(sale.id)).map(fromShop),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** Sales under the day they were made, newest day first. */
export function byDay(
  sales: readonly ListedSale[],
  now: Date,
): { day: string; sales: ListedSale[] }[] {
  const today = formatDate(now);
  const yesterday = formatDate(new Date(now.getTime() - 86_400_000));
  const days = new Map<string, ListedSale[]>();
  for (const sale of sales) {
    const day = formatDate(sale.at);
    days.set(day, [...(days.get(day) ?? []), sale]);
  }
  return [...days].map(([day, held]) => ({
    day: day === today ? "Today" : day === yesterday ? "Yesterday" : day,
    sales: held,
  }));
}
