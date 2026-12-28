import {
  localPhone,
  type PublicInvoice,
  Quantity,
  rateWord,
} from "@omari/core";
import { rgb } from "pdf-lib";

import {
  day,
  figure,
  GOLD,
  INK,
  MARGIN,
  money,
  openPaper,
  PALE,
  RIGHT,
  SOFT,
} from "@omari/paper";

/*
 * A quote or an invoice as an A4 PDF: the shop's own letterhead, who it is
 * for, a table of what it is for, and what is left to pay. Drawn from the
 * same record as the page the customer opens.
 */

/** Where each column of figures ends. */
const COLUMNS = { count: 340, each: 422, total: RIGHT - 10 };
const NAME_WIDTH = 222;

export async function invoicePdf(
  invoice: PublicInvoice,
  /** The business's logo, a PNG; none when it has none or it did not come. */
  logo?: Uint8Array,
): Promise<Uint8Array> {
  const quote = invoice.kind === "QUOTE";
  const word = quote ? "Quote" : "Invoice";
  const paper = await openPaper(
    `${word} ${invoice.number ?? ""}, ${invoice.business}`,
  );
  const { bold, linesOf, regular, room, rule, write } = paper;
  const heads = () => {
    paper.page.drawRectangle({
      color: INK,
      height: 22,
      width: RIGHT - MARGIN,
      x: MARGIN,
      y: paper.y - 7,
    });
    const style = { colour: rgb(1, 1, 1), font: bold, size: 9 };
    write("Description", { ...style, x: MARGIN + 10 });
    write("Quantity", { ...style, end: COLUMNS.count });
    write("Price (GHS)", { ...style, end: COLUMNS.each });
    write("Amount (GHS)", { ...style, end: COLUMNS.total });
    paper.y -= 24;
  };
  // The shop on the left, what this is on the right.
  const top = paper.y;
  const { contactPhone, tagline } = invoice.brand;
  await paper.letterhead({
    lines: [
      tagline,
      invoice.branch,
      contactPhone && localPhone(contactPhone),
      invoice.tin && `TIN ${invoice.tin}`,
    ],
    logo,
    name: invoice.business,
  });
  const left = paper.y;
  paper.y = top - 20;
  write(word.toUpperCase(), { end: RIGHT, font: bold, size: 24 });
  paper.y -= 24;
  for (const [label, value] of [
    ["Number", invoice.number ?? ""],
    ["Date", invoice.issuedOn ? day(invoice.issuedOn) : ""],
    [quote ? "Good until" : "Due", day(invoice.dueOn)],
    ["Your order", invoice.reference ?? ""],
  ] as const) {
    if (!value) continue;
    write(label, { colour: SOFT, end: RIGHT - 118, size: 9.5 });
    write(value.slice(0, 24), { end: RIGHT, font: bold, size: 9.5 });
    paper.y -= 15;
  }
  paper.y = Math.min(left, paper.y) - 6;
  rule(GOLD, 2.5);
  paper.y -= 24;

  write(quote ? "Quote for" : "Bill to", { colour: SOFT, size: 9 });
  paper.y -= 15;
  for (const line of linesOf(invoice.customer.name, 300, bold, 12)) {
    write(line, { font: bold, size: 12 });
    paper.y -= 15;
  }
  for (const line of [
    ...(invoice.customer.address
      ? linesOf(invoice.customer.address, 300, regular, 9.5)
      : []),
    ...(invoice.customer.tin ? [`TIN ${invoice.customer.tin}`] : []),
  ]) {
    write(line, { colour: SOFT, size: 9.5 });
    paper.y -= 13;
  }
  paper.y -= 20;

  heads();
  for (const line of invoice.lines) {
    const name = linesOf(line.name, NAME_WIDTH);
    const less = line.discount === "0" ? null : `Less ${money(line.discount)}`;
    room(name.length * 13 + (less ? 12 : 0) + 14, heads);
    paper.y -= 6;
    write(
      `${Quantity.format(Quantity.fromWire(line.count))} ${line.unit}`.slice(
        0,
        18,
      ),
      { end: COLUMNS.count },
    );
    write(figure(line.unitPrice), { end: COLUMNS.each });
    write(figure(line.lineTotal), { end: COLUMNS.total });
    for (const [at, part] of name.entries()) {
      if (at > 0) paper.y -= 13;
      write(part, { x: MARGIN + 10 });
    }
    if (less) {
      paper.y -= 12;
      write(less, { colour: SOFT, size: 8.5, x: MARGIN + 10 });
    }
    paper.y -= 9;
    rule();
    paper.y -= 8;
  }

  // The sums stand together: never a total alone on a page.
  const sums: [string, string][] = [
    ...(invoice.discount === "0"
      ? []
      : [["Discount given", money(invoice.discount)] as [string, string]]),
    ...(invoice.tax?.parts ?? []).map((part): [string, string] => [
      `${part.name}, ${rateWord(part.rateBp)}${invoice.tax?.inclusive ? " (in the prices)" : ""}`,
      money(part.amount),
    ]),
  ];
  const part = invoice.paid !== "0";
  room(sums.length * 16 + (part ? 86 : 44));
  paper.y -= 10;
  for (const [label, value] of sums) {
    write(label, { colour: SOFT, end: COLUMNS.each });
    write(value, { end: COLUMNS.total });
    paper.y -= 16;
  }
  const big = (label: string, value: string) => {
    paper.page.drawRectangle({
      color: PALE,
      height: 28,
      width: 250,
      x: RIGHT - 250,
      y: paper.y - 10,
    });
    write(label, { font: bold, size: 12, x: RIGHT - 240 });
    write(value, { end: COLUMNS.total, font: bold, size: 13 });
    paper.y -= 34;
  };
  if (part) {
    write("Total", { font: bold, end: COLUMNS.each });
    write(money(invoice.total), { end: COLUMNS.total, font: bold });
    paper.y -= 16;
    write("Paid", { colour: SOFT, end: COLUMNS.each });
    write(money(invoice.paid), { end: COLUMNS.total });
    paper.y -= 28;
    big("Left to pay", money(invoice.left));
  } else big("Total", money(invoice.total));

  const stamp =
    invoice.state === "VOID"
      ? "CANCELLED"
      : invoice.state === "PAID"
        ? "PAID"
        : null;
  if (stamp) {
    write(stamp, { colour: GOLD, font: bold, size: 20 });
    paper.y -= 26;
  }
  for (const [title, text] of [
    ["Note", invoice.note],
    ["Terms", invoice.terms],
  ] as const) {
    if (!text) continue;
    const lines = linesOf(text, RIGHT - MARGIN, regular, 9.5);
    room(34);
    paper.y -= 8;
    write(title, { font: bold });
    paper.y -= 15;
    for (const line of lines) {
      room(14);
      write(line, { colour: SOFT, size: 9.5 });
      paper.y -= 13;
    }
  }

  return paper.finish(`${word} ${invoice.number ?? ""}`);
}
