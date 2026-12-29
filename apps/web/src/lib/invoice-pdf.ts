import {
  localPhone,
  type PublicInvoice,
  Quantity,
  rateWord,
} from "@omari/core";
import { day, figure, money, sheetPdf } from "@omari/paper";

/*
 * A quote or an invoice as an A4 PDF: the shop's own letterhead, who it is
 * for, a table of what it is for, and what is left to pay. Drawn from the
 * same record as the page the customer opens.
 */
export function invoicePdf(
  invoice: PublicInvoice,
  /** The business's logo, a PNG; none when it has none or it did not come. */
  logo?: Uint8Array,
): Promise<Uint8Array> {
  const quote = invoice.kind === "QUOTE";
  const word = quote ? "Quote" : "Invoice";
  const number = invoice.number ?? "";
  const { contactPhone, tagline } = invoice.brand;
  const part = invoice.paid !== "0";
  return sheetPdf({
    facts: [
      ["Number", number],
      ["Date", invoice.issuedOn ? day(invoice.issuedOn) : ""],
      [quote ? "Good until" : "Due", day(invoice.dueOn)],
      ["Your order", invoice.reference ?? ""],
    ],
    file: `${word} ${number}, ${invoice.business}`,
    foot: `${word} ${number}`,
    from: {
      lines: [
        tagline,
        invoice.branch,
        contactPhone && localPhone(contactPhone),
        invoice.tin && `TIN ${invoice.tin}`,
      ],
      logo,
      name: invoice.business,
    },
    heads: {
      count: "Quantity",
      each: "Price (GHS)",
      name: "Description",
      total: "Amount (GHS)",
    },
    notes: [
      ["Note", invoice.note],
      ["Terms", invoice.terms],
    ],
    parties: [
      {
        lines: [
          invoice.customer.address,
          invoice.customer.tin && `TIN ${invoice.customer.tin}`,
        ],
        name: invoice.customer.name,
        title: quote ? "Quote for" : "Bill to",
      },
    ],
    rows: invoice.lines.map((line) => ({
      count:
        `${Quantity.format(Quantity.fromWire(line.count))} ${line.unit}`.slice(
          0,
          18,
        ),
      each: figure(line.unitPrice),
      name: line.name,
      total: figure(line.lineTotal),
      under: line.discount === "0" ? null : `Less ${money(line.discount)}`,
    })),
    stamp:
      invoice.state === "VOID"
        ? "CANCELLED"
        : invoice.state === "PAID"
          ? "PAID"
          : null,
    sums: [
      ...(invoice.discount === "0"
        ? []
        : [{ label: "Discount given", value: money(invoice.discount) }]),
      ...(invoice.tax?.parts ?? []).map((one) => ({
        label: `${one.name}, ${rateWord(one.rateBp)}${invoice.tax?.inclusive ? " (in the prices)" : ""}`,
        value: money(one.amount),
      })),
      ...(part
        ? [
            { label: "Total", strong: true, value: money(invoice.total) },
            { label: "Paid", value: money(invoice.paid) },
          ]
        : []),
    ],
    total: part
      ? ["Left to pay", money(invoice.left)]
      : ["Total", money(invoice.total)],
    word,
  });
}
