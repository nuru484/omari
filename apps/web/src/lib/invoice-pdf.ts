import {
  BRAND_BLACK,
  BRAND_GOLD,
  localPhone,
  LOGO,
  Money,
  type PublicInvoice,
  Quantity,
  rateWord,
} from "@omari/core";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";

import { plainLetters, wrap } from "./receipt-pdf";

/*
 * A quote or an invoice as an A4 PDF: the shop's own letterhead, who it is
 * for, a table of what it is for, and what is left to pay. Drawn from the
 * same record as the page the customer opens.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 48;
const RIGHT = A4[0] - MARGIN;
/** Below this a page is full: its foot begins. */
const FOOT = MARGIN + 34;
const hex = (code: string) =>
  rgb(
    parseInt(code.slice(1, 3), 16) / 255,
    parseInt(code.slice(3, 5), 16) / 255,
    parseInt(code.slice(5, 7), 16) / 255,
  );
const INK = hex(BRAND_BLACK);
const GOLD = hex(BRAND_GOLD);
const SOFT = rgb(0.36, 0.345, 0.314);
const RULE = rgb(0.906, 0.882, 0.824);
const PALE = rgb(0.984, 0.969, 0.929);

const money = (wire: string) => Money.format(Money.fromWire(wire));
/** Without the currency, for a column headed with it. */
const figure = (wire: string) => money(wire).replace("GHS ", "");
const day = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));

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
  const pdf = await PDFDocument.create();
  pdf.setTitle(
    plainLetters(`${word} ${invoice.number ?? ""}, ${invoice.business}`),
  );
  pdf.setProducer("Omari");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(A4);
  let y = A4[1] - MARGIN;

  interface Style {
    colour?: ReturnType<typeof rgb>;
    font?: PDFFont;
    /** Where the words end, for ones set to the right. */
    end?: number;
    size?: number;
    x?: number;
  }
  const write = (text: string, at: Style = {}) => {
    const font = at.font ?? regular;
    const size = at.size ?? 10;
    const said = plainLetters(text);
    page.drawText(said, {
      color: at.colour ?? INK,
      font,
      size,
      x:
        at.end === undefined
          ? (at.x ?? MARGIN)
          : at.end - font.widthOfTextAtSize(said, size),
      y,
    });
  };
  const linesOf = (text: string, width: number, font = regular, size = 10) =>
    text
      .split("\n")
      .flatMap((part) =>
        wrap(plainLetters(part), width, (one) =>
          font.widthOfTextAtSize(one, size),
        ),
      );
  const rule = (colour = RULE, thickness = 0.75) => {
    page.drawLine({
      color: colour,
      end: { x: RIGHT, y },
      start: { x: MARGIN, y },
      thickness,
    });
  };
  const heads = () => {
    page.drawRectangle({
      color: INK,
      height: 22,
      width: RIGHT - MARGIN,
      x: MARGIN,
      y: y - 7,
    });
    const style = { colour: rgb(1, 1, 1), font: bold, size: 9 };
    write("Description", { ...style, x: MARGIN + 10 });
    write("Quantity", { ...style, end: COLUMNS.count });
    write("Price (GHS)", { ...style, end: COLUMNS.each });
    write("Amount (GHS)", { ...style, end: COLUMNS.total });
    y -= 24;
  };
  /** Makes sure so much is free here, or turns the page. */
  const room = (height: number, table = false) => {
    if (y - height >= FOOT) return;
    page = pdf.addPage(A4);
    y = A4[1] - MARGIN - 10;
    if (table) heads();
  };

  // The shop on the left, what this is on the right.
  const top = y;
  const image = logo && (await pdf.embedPng(logo).catch(() => null));
  if (image) {
    const { height, width } = image.scaleToFit(150, 56);
    page.drawImage(image, { height, width, x: MARGIN, y: y - height });
    y -= height + 20;
  } else y -= 16;
  for (const line of linesOf(invoice.business, 280, bold, 15)) {
    write(line, { font: bold, size: 15 });
    y -= 18;
  }
  const { contactPhone, tagline } = invoice.brand;
  for (const line of [
    tagline,
    invoice.branch,
    contactPhone && localPhone(contactPhone),
    invoice.tin && `TIN ${invoice.tin}`,
  ].flatMap((one) => (one ? linesOf(one, 280, regular, 9.5) : []))) {
    write(line, { colour: SOFT, size: 9.5 });
    y -= 13;
  }
  const left = y;
  y = top - 20;
  write(word.toUpperCase(), { end: RIGHT, font: bold, size: 24 });
  y -= 24;
  for (const [label, value] of [
    ["Number", invoice.number ?? ""],
    ["Date", invoice.issuedOn ? day(invoice.issuedOn) : ""],
    [quote ? "Good until" : "Due", day(invoice.dueOn)],
    ["Your order", invoice.reference ?? ""],
  ] as const) {
    if (!value) continue;
    write(label, { colour: SOFT, end: RIGHT - 118, size: 9.5 });
    write(value.slice(0, 24), { end: RIGHT, font: bold, size: 9.5 });
    y -= 15;
  }
  y = Math.min(left, y) - 6;
  rule(GOLD, 2.5);
  y -= 24;

  write(quote ? "Quote for" : "Bill to", { colour: SOFT, size: 9 });
  y -= 15;
  for (const line of linesOf(invoice.customer.name, 300, bold, 12)) {
    write(line, { font: bold, size: 12 });
    y -= 15;
  }
  for (const line of [
    ...(invoice.customer.address
      ? linesOf(invoice.customer.address, 300, regular, 9.5)
      : []),
    ...(invoice.customer.tin ? [`TIN ${invoice.customer.tin}`] : []),
  ]) {
    write(line, { colour: SOFT, size: 9.5 });
    y -= 13;
  }
  y -= 20;

  heads();
  for (const line of invoice.lines) {
    const name = linesOf(line.name, NAME_WIDTH);
    const less = line.discount === "0" ? null : `Less ${money(line.discount)}`;
    room(name.length * 13 + (less ? 12 : 0) + 14, true);
    y -= 6;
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
      if (at > 0) y -= 13;
      write(part, { x: MARGIN + 10 });
    }
    if (less) {
      y -= 12;
      write(less, { colour: SOFT, size: 8.5, x: MARGIN + 10 });
    }
    y -= 9;
    rule();
    y -= 8;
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
  y -= 10;
  for (const [label, value] of sums) {
    write(label, { colour: SOFT, end: COLUMNS.each });
    write(value, { end: COLUMNS.total });
    y -= 16;
  }
  const big = (label: string, value: string) => {
    page.drawRectangle({
      color: PALE,
      height: 28,
      width: 250,
      x: RIGHT - 250,
      y: y - 10,
    });
    write(label, { font: bold, size: 12, x: RIGHT - 240 });
    write(value, { end: COLUMNS.total, font: bold, size: 13 });
    y -= 34;
  };
  if (part) {
    write("Total", { font: bold, end: COLUMNS.each });
    write(money(invoice.total), { end: COLUMNS.total, font: bold });
    y -= 16;
    write("Paid", { colour: SOFT, end: COLUMNS.each });
    write(money(invoice.paid), { end: COLUMNS.total });
    y -= 20;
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
    y -= 26;
  }
  for (const [title, text] of [
    ["Note", invoice.note],
    ["Terms", invoice.terms],
  ] as const) {
    if (!text) continue;
    const lines = linesOf(text, RIGHT - MARGIN, regular, 9.5);
    room(34);
    y -= 8;
    write(title, { font: bold });
    y -= 15;
    for (const line of lines) {
      room(14);
      write(line, { colour: SOFT, size: 9.5 });
      y -= 13;
    }
  }

  // The foot of every page, once it is known how many there are.
  const pages = pdf.getPages();
  const [, , , height = 1] = LOGO.nameBox.split(" ").map(Number);
  for (const [at, one] of pages.entries()) {
    page = one;
    y = MARGIN + 16;
    rule();
    const mark = { scale: 11 / height, x: MARGIN, y: MARGIN + 6 };
    page.drawSvgPath(LOGO.gold, { ...mark, color: GOLD });
    page.drawSvgPath(LOGO.arc + LOGO.word, { ...mark, color: INK });
    y = MARGIN - 3;
    write(
      `${word} ${invoice.number ?? ""}, page ${String(at + 1)} of ${String(pages.length)}`,
      { colour: SOFT, end: RIGHT, size: 8.5 },
    );
  }
  return pdf.save();
}
