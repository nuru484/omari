import { rgb } from "pdf-lib";

import {
  GOLD,
  INK,
  MARGIN,
  openPaper,
  PALE,
  type Paper,
  RIGHT,
  SOFT,
} from "./pdf-paper";

/*
 * The one A4 sheet that invoices, receipts and delivery records are drawn
 * on: whose it is on the left, what it is on the right, who it is between,
 * a table of what it is for, and what that comes to.
 */

type Named = readonly [label: string, value: string];
/** What a row says under each heading; empty leaves its place blank. */
interface Cells {
  count: string;
  each: string;
  name: string;
  total: string;
}

export interface Sheet {
  /** What it is of, on the right under its name. One with no value is left out. */
  facts: readonly Named[];
  /** What the file and its tab are called. */
  file: string;
  /** Whose paper it is. */
  from: Parameters<Paper["letterhead"]>[0];
  /** What the foot of every page calls it. */
  foot: string;
  heads: Cells;
  notes?: readonly (readonly [title: string, text: null | string])[];
  /** Who it is between, side by side: one or two. */
  parties: readonly {
    lines: readonly (null | string)[];
    name: string;
    title: string;
  }[];
  rows: readonly (Cells & { under?: null | string })[];
  /** Lines to sign on, each with whose it is. */
  signs?: readonly string[];
  /** One word across the foot of it, such as PAID. */
  stamp?: null | string;
  /** Each sum above the last one; `strong` stands out. */
  sums: readonly { label: string; strong?: boolean; value: string }[];
  /** The figure it all comes to; none where no amounts are known. */
  total: Named | null;
  /** What it is: "Invoice". */
  word: string;
}

/** Where each column of figures ends. */
const ENDS = { count: 340, each: 422, total: RIGHT - 10 };
const NAME_WIDTH = 222;
const HALF = (RIGHT - MARGIN) / 2;

export async function sheetPdf(sheet: Sheet): Promise<Uint8Array> {
  const paper = await openPaper(sheet.file);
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
    write(sheet.heads.name, { ...style, x: MARGIN + 10 });
    write(sheet.heads.count, { ...style, end: ENDS.count });
    write(sheet.heads.each, { ...style, end: ENDS.each });
    write(sheet.heads.total, { ...style, end: ENDS.total });
    paper.y -= 24;
  };

  // Whose it is on the left, what this is on the right.
  const top = paper.y;
  await paper.letterhead(sheet.from);
  const left = paper.y;
  paper.y = top - 20;
  write(sheet.word.toUpperCase(), { end: RIGHT, font: bold, size: 24 });
  paper.y -= 24;
  for (const [label, value] of sheet.facts) {
    if (!value) continue;
    write(label, { colour: SOFT, end: RIGHT - 118, size: 9.5 });
    write(value.slice(0, 24), { end: RIGHT, font: bold, size: 9.5 });
    paper.y -= 15;
  }
  paper.y = Math.min(left, paper.y) - 6;
  rule(GOLD, 2.5);
  paper.y -= 24;

  const partiesFrom = paper.y;
  let lowest = paper.y;
  for (const [at, party] of sheet.parties.entries()) {
    const x = MARGIN + at * HALF;
    const width = sheet.parties.length > 1 ? HALF - 20 : 300;
    paper.y = partiesFrom;
    write(party.title, { colour: SOFT, size: 9, x });
    paper.y -= 15;
    for (const line of linesOf(party.name, width, bold, 12)) {
      write(line, { font: bold, size: 12, x });
      paper.y -= 15;
    }
    for (const line of party.lines.flatMap((one) =>
      one ? linesOf(one, width, regular, 9.5) : [],
    )) {
      write(line, { colour: SOFT, size: 9.5, x });
      paper.y -= 13;
    }
    lowest = Math.min(lowest, paper.y);
  }
  paper.y = lowest - 20;

  heads();
  for (const row of sheet.rows) {
    const name = linesOf(row.name, NAME_WIDTH);
    const under = row.under ? linesOf(row.under, NAME_WIDTH, regular, 8.5) : [];
    room(name.length * 13 + under.length * 12 + 14, heads);
    paper.y -= 6;
    write(row.count, { end: ENDS.count });
    write(row.each, { end: ENDS.each });
    write(row.total, { end: ENDS.total });
    for (const [at, part] of name.entries()) {
      if (at > 0) paper.y -= 13;
      write(part, { x: MARGIN + 10 });
    }
    for (const part of under) {
      paper.y -= 12;
      write(part, { colour: SOFT, size: 8.5, x: MARGIN + 10 });
    }
    paper.y -= 9;
    rule();
    paper.y -= 8;
  }

  // The sums stand together: never a total alone on a page.
  room(sheet.sums.length * 16 + 58);
  paper.y -= 10;
  for (const { label, strong, value } of sheet.sums) {
    write(label, {
      end: ENDS.each,
      ...(strong ? { font: bold } : { colour: SOFT }),
    });
    write(value, { end: ENDS.total, ...(strong ? { font: bold } : {}) });
    paper.y -= 16;
  }
  if (sheet.total) {
    // Clear of the last sum, or of the table where there is none.
    paper.y -= sheet.sums.length > 0 ? 12 : 16;
    const [label, value] = sheet.total;
    paper.page.drawRectangle({
      color: PALE,
      height: 28,
      width: 250,
      x: RIGHT - 250,
      y: paper.y - 10,
    });
    write(label, { font: bold, size: 12, x: RIGHT - 240 });
    write(value, { end: ENDS.total, font: bold, size: 13 });
    paper.y -= 34;
  }
  if (sheet.stamp) {
    write(sheet.stamp, { colour: GOLD, font: bold, size: 20 });
    paper.y -= 26;
  }
  for (const [title, text] of sheet.notes ?? []) {
    if (!text) continue;
    room(34);
    paper.y -= 8;
    write(title, { font: bold });
    paper.y -= 15;
    for (const line of linesOf(text, RIGHT - MARGIN, regular, 9.5)) {
      room(14);
      write(line, { colour: SOFT, size: 9.5 });
      paper.y -= 13;
    }
  }
  if (sheet.signs?.length) {
    room(70);
    paper.y -= 52;
    for (const [at, who] of sheet.signs.entries()) {
      const x = MARGIN + at * HALF;
      paper.page.drawLine({
        color: SOFT,
        end: { x: x + HALF - 40, y: paper.y },
        start: { x, y: paper.y },
        thickness: 0.75,
      });
      paper.y -= 13;
      write(who, { colour: SOFT, size: 9, x });
      paper.y += 13;
    }
  }
  return paper.finish(sheet.foot);
}
