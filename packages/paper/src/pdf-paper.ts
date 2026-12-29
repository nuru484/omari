import { BRAND_BLACK, BRAND_GOLD, LOGO, Money } from "@omari/core";
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";

import { plainLetters, wrap } from "./letters";

/*
 * The A4 paper invoices and statements are drawn on: the shop's letterhead,
 * a pen that knows how far down the page it is, and a foot with the number
 * of every page.
 */

export const A4: [number, number] = [595.28, 841.89];
export const MARGIN = 48;
export const RIGHT = A4[0] - MARGIN;
/** Below this a page is full: its foot begins. */
const FOOT = MARGIN + 34;
const hex = (code: string) =>
  rgb(
    parseInt(code.slice(1, 3), 16) / 255,
    parseInt(code.slice(3, 5), 16) / 255,
    parseInt(code.slice(5, 7), 16) / 255,
  );
export const INK = hex(BRAND_BLACK);
export const GOLD = hex(BRAND_GOLD);
export const SOFT = rgb(0.36, 0.345, 0.314);
export const RULE = rgb(0.906, 0.882, 0.824);
export const PALE = rgb(0.984, 0.969, 0.929);

export const money = (wire: string) => Money.format(Money.fromWire(wire));
/** Without the currency, for a column headed with it. */
export const figure = (wire: string) => money(wire).replace("GHS ", "");
export const day = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));

export interface Style {
  colour?: ReturnType<typeof rgb>;
  /** Where the words end, for ones set to the right. */
  end?: number;
  font?: PDFFont;
  size?: number;
  x?: number;
}

export interface Paper {
  bold: PDFFont;
  /** Numbers every page, once it is known how many there are. */
  finish: (name: string) => Promise<Uint8Array>;
  /** The shop at the top left, under its logo. */
  letterhead: (shop: {
    lines: (null | string)[];
    /** A PNG, or Omari's own mark on its own papers. */
    logo: "OMARI" | Uint8Array | undefined;
    name: string;
  }) => Promise<void>;
  linesOf: (
    text: string,
    width: number,
    font?: PDFFont,
    size?: number,
  ) => string[];
  page: PDFPage;
  regular: PDFFont;
  /** Makes sure so much is free here, or turns the page and says its headings again. */
  room: (height: number, heads?: () => void) => void;
  rule: (colour?: ReturnType<typeof rgb>, thickness?: number) => void;
  write: (text: string, at?: Style) => void;
  /** How far up the page the pen is. */
  y: number;
}

export async function openPaper(title: string): Promise<Paper> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(plainLetters(title));
  pdf.setProducer("Omari");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const paper: Paper = {
    bold,
    finish: async (name) => {
      const pages = pdf.getPages();
      const [, , , height = 1] = LOGO.nameBox.split(" ").map(Number);
      for (const [at, one] of pages.entries()) {
        paper.page = one;
        paper.y = MARGIN + 16;
        paper.rule();
        const mark = { scale: 11 / height, x: MARGIN, y: MARGIN + 6 };
        one.drawSvgPath(LOGO.gold, { ...mark, color: GOLD });
        one.drawSvgPath(LOGO.arc + LOGO.word, { ...mark, color: INK });
        paper.y = MARGIN - 3;
        paper.write(
          `${name}, page ${String(at + 1)} of ${String(pages.length)}`,
          { colour: SOFT, end: RIGHT, size: 8.5 },
        );
      }
      return pdf.save();
    },
    letterhead: async ({ lines, logo, name }) => {
      const image =
        logo && logo !== "OMARI"
          ? await pdf.embedPng(logo).catch(() => null)
          : null;
      if (logo === "OMARI") {
        const [, , , high = 1] = LOGO.nameBox.split(" ").map(Number);
        const mark = { scale: 30 / high, x: MARGIN, y: paper.y };
        paper.page.drawSvgPath(LOGO.gold, { ...mark, color: GOLD });
        paper.page.drawSvgPath(LOGO.arc + LOGO.word, { ...mark, color: INK });
        paper.y -= 52;
      } else if (image) {
        const { height, width } = image.scaleToFit(150, 56);
        paper.page.drawImage(image, {
          height,
          width,
          x: MARGIN,
          y: paper.y - height,
        });
        paper.y -= height + 20;
      } else paper.y -= 16;
      for (const line of paper.linesOf(name, 280, bold, 15)) {
        paper.write(line, { font: bold, size: 15 });
        paper.y -= 18;
      }
      for (const line of lines.flatMap((one) =>
        one ? paper.linesOf(one, 280, regular, 9.5) : [],
      )) {
        paper.write(line, { colour: SOFT, size: 9.5 });
        paper.y -= 13;
      }
    },
    linesOf: (text, width, font = regular, size = 10) =>
      text
        .split("\n")
        .flatMap((part) =>
          wrap(plainLetters(part), width, (one) =>
            font.widthOfTextAtSize(one, size),
          ),
        ),
    page: pdf.addPage(A4),
    regular,
    room: (height, heads) => {
      if (paper.y - height >= FOOT) return;
      paper.page = pdf.addPage(A4);
      paper.y = A4[1] - MARGIN - 10;
      heads?.();
    },
    rule: (colour = RULE, thickness = 0.75) => {
      paper.page.drawLine({
        color: colour,
        end: { x: RIGHT, y: paper.y },
        start: { x: MARGIN, y: paper.y },
        thickness,
      });
    },
    write: (text, at = {}) => {
      const font = at.font ?? regular;
      const size = at.size ?? 10;
      const said = plainLetters(text);
      paper.page.drawText(said, {
        color: at.colour ?? INK,
        font,
        size,
        x:
          at.end === undefined
            ? (at.x ?? MARGIN)
            : at.end - font.widthOfTextAtSize(said, size),
        y: paper.y,
      });
    },
    y: A4[1] - MARGIN,
  };
  return paper;
}
