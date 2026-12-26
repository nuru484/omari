import {
  methodWord,
  Money,
  Quantity,
  type SaleView,
  type TenderMethod,
} from "@omari/core";

import type { saleDetail } from "./counter";
import { formatDate, formatTime } from "./format";
import type { Receipt } from "./receipt";
import type { Shop } from "./sync";

/** One sale as its page shows it: from this phone's own copy, or the shop's. */
export interface ShownSale {
  canAttach: boolean;
  canReturn: boolean;
  /** Why the server has not simply taken it, on the phone that made it. */
  notice: "held" | "rejected" | "waiting" | null;
  receipt: Receipt;
  seller: null | string;
  /** The receipt's link, to share on its own. */
  token: null | string;
}

const when = (iso: string) => {
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};
const lineOf = (line: {
  count: string;
  lineTotal: string;
  name: string;
  unitPrice: string;
}) => ({
  amount: line.lineTotal,
  count: Quantity.format(Quantity.fromWire(line.count)),
  name: line.name.replace(/, piece$/, ""),
  price: line.unitPrice,
});
const how = (method: TenderMethod, reference: null | string) =>
  `${methodWord(method)}${reference ? `, ${reference}` : ""}`;

export function fromPhone(
  detail: NonNullable<Awaited<ReturnType<typeof saleDetail>>>,
  shop: null | Shop,
  receiptUrl: string,
): ShownSale {
  const { customer, record, sale } = detail;
  const lines = record?.lines ?? [];
  const tax = Money.sum(
    (record?.taxParts ?? []).map((part) => Money.fromWire(part.amount)),
  );
  return {
    canAttach:
      sale.sync === "synced" &&
      record?.kind === "AMOUNT_ONLY" &&
      lines.length === 0,
    canReturn: sale.sync === "synced" && sale.payState === null,
    notice: sale.sync === "synced" ? null : sale.sync,
    receipt: {
      branch: shop?.branch ?? "",
      business: shop?.business ?? "",
      customer,
      lines: lines.map(lineOf),
      link: sale.receiptToken ? `${receiptUrl}/${sale.receiptToken}` : null,
      note: record?.note ?? null,
      number: sale.number,
      paid: (record?.tenders ?? []).map((tender) => ({
        amount: tender.amount,
        how: how(tender.method, tender.reference),
      })),
      tax: tax > 0n ? Money.toWire(tax) : null,
      total: sale.total,
      when: when(sale.occurredAt),
    },
    seller: sale.seller,
    token: sale.receiptToken,
  };
}

export function fromShop(
  sale: SaleView,
  shop: null | Shop,
  receiptUrl: string,
): ShownSale {
  const token = sale.receiptPath?.split("/").at(-1) ?? null;
  return {
    canAttach: sale.needsDetails,
    canReturn: sale.status === "COMPLETED",
    notice: null,
    receipt: {
      branch: shop?.branch ?? "",
      business: shop?.business ?? "",
      customer: sale.customer,
      lines: sale.lines.map(lineOf),
      link: token ? `${receiptUrl}/${token}` : null,
      note: sale.note,
      number: sale.number,
      paid: sale.tenders.map((tender) => ({
        amount: tender.amount,
        how: how(tender.method, tender.reference),
      })),
      tax: sale.tax?.total ?? null,
      total: sale.total,
      when: when(sale.occurredAt),
    },
    seller: sale.seller,
    token,
  };
}
