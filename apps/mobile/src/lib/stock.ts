import {
  type AdjustmentReason,
  Money,
  type MovementView,
  newId,
  Quantity,
  type ReceiptView,
  type StockRow,
} from "@omari/core";

import type { Session } from "./session";

/** A line of a receipt as it is typed on the phone. */
export interface ReceiptLineDraft {
  baseUnit: string;
  /** Cedis one of the unit cost, as typed; empty when not known. */
  cost: string;
  /** How many of the unit, as typed. */
  count: string;
  id: string;
  name: string;
  unit: { factor: string; id: string; name: string };
}

const typed = <T>(parse: (text: string) => T, text: string): null | T => {
  try {
    return parse(text);
  } catch {
    return null;
  }
};

/** What is wrong with a receipt line as typed; empty when it reads. */
export function lineProblems(line: ReceiptLineDraft): {
  cost?: string;
  count?: string;
} {
  const count = typed(Quantity.parse, line.count);
  const each = line.cost.trim() === "" ? 0n : typed(Money.parse, line.cost);
  return {
    ...(count === null || count <= 0n
      ? { count: "Enter how many, such as 3 or 0.5." }
      : {}),
    ...(each === null || each < 0n
      ? { cost: "Enter what one cost, such as 100.00, or leave it empty." }
      : {}),
  };
}

/** How many base units a typed count of a unit comes to, in words; null when it does not read. */
export function comesTo(line: ReceiptLineDraft): null | string {
  const count = typed(Quantity.parse, line.count);
  if (count === null || count <= 0n) return null;
  const base = (count * BigInt(line.unit.factor) + 500n) / 1000n;
  return `${Quantity.format(Quantity.of(base))} ${line.baseUnit}`;
}

/**
 * The server's side of a business's stock, as the signed-in member (design
 * 7.5). Receiving and adjusting need the network for now; doing them
 * offline joins with the sync of stock operations (build plan 3.4).
 */
export function createStock(session: Pick<Session, "request">) {
  const at = (businessId: string, rest: string) =>
    `/businesses/${businessId}/stock${rest}`;
  const query = (values: Record<string, string | undefined>) => {
    const text = Object.entries(values)
      .filter(([, value]) => value)
      .map(([key, value]) => `${key}=${encodeURIComponent(value ?? "")}`)
      .join("&");
    return text ? `?${text}` : "";
  };
  return {
    /** Changes stock by hand. `id` is made once per try, so a retry is not a second change. */
    adjust: async (
      businessId: string,
      change: {
        branchId: string;
        id: string;
        note: null | string;
        /** Signed thousandths of the base unit. */
        quantity: string;
        reason: AdjustmentReason;
        variantId: string;
      },
    ) =>
      (await session.request(
        "POST",
        at(businessId, "/adjustments"),
        change,
      )) as { onHand: string },
    list: async (
      businessId: string,
      filter: { after?: string; branchId: string; low?: "1"; search?: string },
    ) =>
      (await session.request("GET", at(businessId, query(filter)))) as {
        next: null | string;
        stock: StockRow[];
      },
    movements: async (
      businessId: string,
      filter: { after?: string; branchId?: string; variantId?: string },
    ) =>
      (await session.request(
        "GET",
        at(businessId, `/movements${query(filter)}`),
      )) as { movements: MovementView[]; next: null | string },
    /** Records what came in, from the lines as typed. `receiptId` is made once per form. */
    receive: async (
      businessId: string,
      receipt: {
        branchId: string;
        lines: readonly ReceiptLineDraft[];
        receiptId: string;
        supplier: string;
      },
    ) =>
      (await session.request("POST", at(businessId, "/receipts"), {
        branchId: receipt.branchId,
        id: receipt.receiptId,
        lines: receipt.lines.map((line) => ({
          cost:
            line.cost.trim() === ""
              ? null
              : Money.toWire(Money.parse(line.cost)),
          count: Quantity.toWire(Quantity.parse(line.count)),
          id: line.id,
          unitId: line.unit.id,
        })),
        note: null,
        supplier: receipt.supplier.trim() || null,
      })) as ReceiptView,
    setThreshold: async (
      businessId: string,
      variantId: string,
      level: { branchId: string; reorderAt: null | string },
    ) =>
      (await session.request(
        "PUT",
        at(businessId, `/${variantId}/threshold`),
        level,
      )) as { reorderAt: null | string },
  };
}

export type Stock = ReturnType<typeof createStock>;

/** A new line for a receipt, for a unit just picked. */
export const newLine = (
  picked: Omit<ReceiptLineDraft, "cost" | "count" | "id">,
): ReceiptLineDraft => ({ ...picked, cost: "", count: "", id: newId() });

/** "36 piece on hand, low at 40 piece": one item's stock in a line. */
export function stockLine(row: StockRow): string {
  const of = (wire: string) =>
    `${Quantity.format(Quantity.fromWire(wire))} ${row.baseUnit}`;
  return [
    `${of(row.onHand)} on hand`,
    row.reorderAt ? `low at ${of(row.reorderAt)}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}
