import {
  type BrandingView,
  DELIVERY_PAYMENT_WORDS,
  deliveryTotal,
  localPhone,
  Money,
  Quantity,
  type ReceiptView,
} from "@omari/core";
import { day, figure, money, sheetPdf } from "@omari/paper";

/*
 * Stock that came in, as an A4 PDF to file or hand to whoever brought it.
 * What the shop holds and its average cost are its own affair: they stay on
 * the page and are not printed.
 */
export function deliveryPdf(
  receipt: ReceiptView,
  shop: { branch: string; brand?: BrandingView | undefined; name: string },
  /** The business's logo, a PNG; none when it has none or it did not come. */
  logo?: Uint8Array,
): Promise<Uint8Array> {
  const total = deliveryTotal(receipt.lines);
  const priced = total > 0n;
  const paid = receipt.paid ? Money.fromWire(receipt.paid) : Money.of(0n);
  const came = day(receipt.receivedOn);
  const phone = shop.brand?.contactPhone;
  return sheetPdf({
    facts: [
      ["Date received", came],
      ["Supplier's number", receipt.reference ?? ""],
      ["Items", String(receipt.lines.length)],
    ],
    file: `Stock receipt, ${receipt.supplier ?? shop.name}, ${came}`,
    foot: `Stock receipt, ${came}`,
    from: {
      lines: [shop.brand?.tagline ?? null, phone ? localPhone(phone) : null],
      logo,
      name: shop.name,
    },
    heads: {
      count: "Received",
      each: priced ? "Cost each (GHS)" : "",
      name: "Item",
      total: priced ? "Amount (GHS)" : "",
    },
    notes: [["Note", receipt.note]],
    parties: [
      {
        lines: [],
        name: receipt.supplier ?? "Not named",
        title: "Supplier",
      },
      {
        lines: [receipt.by && `Recorded by ${receipt.by}`],
        name: shop.branch,
        title: "Received at",
      },
    ],
    rows: receipt.lines.map((line) => ({
      count:
        `${Quantity.format(Quantity.fromWire(line.count))} ${line.unit}`.slice(
          0,
          18,
        ),
      each: line.cost ? figure(line.cost) : priced ? "Not given" : "",
      name: line.variant ? `${line.product}, ${line.variant}` : line.product,
      total: line.cost ? figure(Money.toWire(deliveryTotal([line]))) : "",
      under: line.batch
        ? `Batch ${line.batch.number}${line.batch.expiresOn ? `, last day ${day(line.batch.expiresOn)}` : ""}`
        : null,
    })),
    signs: ["Delivered by", "Received by"],
    sums:
      priced && paid > 0n
        ? [
            { label: "Total cost", strong: true, value: Money.format(total) },
            {
              label: `Paid${receipt.paidBy ? `, ${DELIVERY_PAYMENT_WORDS[receipt.paidBy].toLowerCase()}` : ""}`,
              value: money(Money.toWire(paid)),
            },
          ]
        : [],
    total: !priced
      ? null
      : paid > 0n && paid < total
        ? ["Left to pay", Money.format(Money.of(total - paid))]
        : paid > 0n
          ? ["Paid in full", Money.format(paid)]
          : ["Total cost", Money.format(total)],
    word: "Stock receipt",
  });
}
