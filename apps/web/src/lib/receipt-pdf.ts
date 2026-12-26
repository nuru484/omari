import {
  BRAND_BLACK,
  BRAND_GOLD,
  localPhone,
  LOGO,
  methodWord,
  Money,
  Quantity,
  type SaleReceiptView,
} from "@omari/core";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";

/*
 * A sale's receipt as an A5 PDF, for a customer to keep. Drawn from the
 * same record as the page it is downloaded from.
 */

const A5: [number, number] = [419.53, 595.28];
const MARGIN = 32;
const RIGHT = A5[0] - MARGIN;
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

/**
 * The letters the PDF's own fonts hold. Akan and Ewe ones become their
 * nearest, and anything else a question mark, so no name can stop a receipt.
 *
 * ponytail: the standard fonts, as they need no file; embed one with these
 * letters if a shop asks for them.
 */
export const plainLetters = (text: string): string =>
  text
    .replace(
      /[ɛƐɔƆŋŊɖƉƒƑɣƔʋƲ₵]/g,
      (letter) =>
        ({
          Ɔ: "O",
          Ɖ: "D",
          Ɛ: "E",
          Ƒ: "F",
          Ɣ: "G",
          Ŋ: "N",
          Ʋ: "V",
          "₵": "GHS ",
          ŋ: "n",
          ƒ: "f",
          ɔ: "o",
          ɖ: "d",
          ɛ: "e",
          ɣ: "g",
          ʋ: "v",
        })[letter] ?? letter,
    )
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

/** Words broken into lines no wider than the space, a long word cut across. */
export function wrap(
  text: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    const joined = line ? `${line} ${rest}` : rest;
    if (measure(joined) <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    while (measure(rest) > width) {
      let cut = rest.length - 1;
      while (cut > 1 && measure(rest.slice(0, cut)) > width) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  return line ? [...lines, line] : lines;
}

const money = (wire: string) => Money.format(Money.fromWire(wire));

export async function receiptPdf(
  receipt: SaleReceiptView,
  /** The business's logo, a PNG; none when it has none or it did not come. */
  logo?: Uint8Array,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(plainLetters(`Receipt ${receipt.number}, ${receipt.business}`));
  pdf.setProducer("Omari");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(A5);
  let y = A5[1] - MARGIN;

  /** Moves down, onto a new page when this one is full. */
  const down = (by: number) => {
    y -= by;
    if (y < MARGIN + 40) {
      page = pdf.addPage(A5);
      y = A5[1] - MARGIN - 12;
    }
  };
  const write = (
    text: string,
    at: {
      colour?: ReturnType<typeof rgb>;
      font?: PDFFont;
      right?: boolean;
      size?: number;
      x?: number;
    } = {},
  ) => {
    const font = at.font ?? regular;
    const size = at.size ?? 10;
    const said = plainLetters(text);
    page.drawText(said, {
      color: at.colour ?? INK,
      font,
      size,
      x: at.right
        ? RIGHT - font.widthOfTextAtSize(said, size)
        : (at.x ?? MARGIN),
      y,
    });
  };
  const rule = (colour = RULE, thickness = 0.75) => {
    page.drawLine({
      color: colour,
      end: { x: RIGHT, y },
      start: { x: MARGIN, y },
      thickness,
    });
  };
  /** Words on the left over as many lines as they need, and an amount on the right. */
  const pair = (
    left: string,
    right: string,
    style: { font?: PDFFont; size?: number; soft?: boolean } = {},
  ) => {
    const font = style.font ?? regular;
    const size = style.size ?? 10;
    const colour = style.soft ? SOFT : INK;
    write(right, { colour, font, right: true, size });
    const room =
      RIGHT - MARGIN - font.widthOfTextAtSize(plainLetters(right), size) - 16;
    wrap(plainLetters(left), room, (text) =>
      font.widthOfTextAtSize(text, size),
    ).forEach((line, at) => {
      if (at > 0) down(size + 3);
      write(line, { colour, font, size });
    });
  };

  // Its logo first. One that cannot be read is left out: the receipt is
  // what matters.
  const image = logo && (await pdf.embedPng(logo).catch(() => null));
  if (image) {
    const { height, width } = image.scaleToFit(120, 44);
    y -= height;
    page.drawImage(image, { height, width, x: MARGIN, y });
    y -= 10;
  }

  // The shop on the left, the receipt's own words on the right.
  y -= 14;
  write("Receipt", { font: bold, right: true, size: 12 });
  const names = wrap(plainLetters(receipt.business), 230, (text) =>
    bold.widthOfTextAtSize(text, 16),
  );
  for (const [at, line] of names.entries()) {
    if (at > 0) down(19);
    write(line, { font: bold, size: 16 });
  }
  down(15);
  write(receipt.brand.tagline ?? receipt.branch, { colour: SOFT });
  write(receipt.number, { colour: SOFT, right: true });
  down(13);
  const { contactPhone, tagline } = receipt.brand;
  write(
    [
      ...(tagline ? [receipt.branch] : []),
      ...(contactPhone ? [localPhone(contactPhone)] : []),
      ...(receipt.tin ? [`TIN ${receipt.tin}`] : []),
    ].join("  "),
    { colour: SOFT },
  );
  write(
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Accra",
    }).format(new Date(receipt.occurredAt)),
    { colour: SOFT, right: true },
  );
  down(12);
  rule(GOLD, 2.5);
  down(22);
  if (receipt.phone) {
    write(`For the customer on ${receipt.phone}`, { colour: SOFT });
    down(20);
  }

  if (receipt.lines.length === 0) {
    pair("Goods", money(receipt.total));
    down(10);
    rule();
    down(16);
  }
  for (const line of receipt.lines) {
    pair(line.name.replace(/, piece$/, ""), money(line.lineTotal));
    down(12);
    write(`${Quantity.format(Quantity.fromWire(line.count))} bought`, {
      colour: SOFT,
      size: 8.5,
    });
    down(8);
    rule();
    down(16);
  }
  down(6);
  pair("Total", money(receipt.total), { font: bold, size: 16 });
  down(22);
  for (const tender of receipt.tenders) {
    pair(methodWord(tender.method), money(tender.amount), { soft: true });
    down(15);
  }
  if (receipt.tax) {
    pair(
      receipt.tax.inclusive ? "Tax, inside the prices" : "Tax",
      money(receipt.tax.total),
      { soft: true },
    );
    down(15);
  }
  if (receipt.footer) {
    down(12);
    for (const line of wrap(plainLetters(receipt.footer), RIGHT - MARGIN, (t) =>
      regular.widthOfTextAtSize(t, 10),
    )) {
      write(line);
      down(14);
    }
  }

  // Omari's name at the foot of the last page.
  const [, , width = 1, height = 1] = LOGO.nameBox.split(" ").map(Number);
  const scale = 14 / height;
  const mark = {
    scale,
    x: (A5[0] - width * scale) / 2,
    y: MARGIN + 8,
  };
  page.drawSvgPath(LOGO.gold, { ...mark, color: GOLD });
  page.drawSvgPath(LOGO.arc + LOGO.word, { ...mark, color: INK });
  return pdf.save();
}
