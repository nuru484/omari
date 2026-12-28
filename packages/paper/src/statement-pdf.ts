import {
  localPhone,
  proofWord,
  STATEMENT_SECTIONS,
  STATEMENT_WORDS,
  type StatementDay,
  type StatementDocument,
  type StatementLine,
  statementNumber,
  type StatementSection,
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
  type Paper,
  RIGHT,
  SOFT,
} from "./pdf-paper";
import { qrPath } from "./qr";

/*
 * A business statement as an A4 PDF, for a lender to read and check: who the
 * business is, its figures, how to check them, and then every record behind
 * them. What the mobile money provider confirmed and what the shop recorded
 * itself stand apart, and are never added together.
 */

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "25 Dec 2026". */
const dayWord = (iso: string): string => {
  const [year = "", month, date] = iso.split("-");
  return `${String(Number(date))} ${MONTHS[Number(month) - 1] ?? ""} ${year}`;
};
const WIDTH = RIGHT - MARGIN;
const SMALL = 8;
const WHITE = rgb(1, 1, 1);
const times = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-GH")} ${n === 1 ? one : many}`;
/** "27 Dec 2026, 14:05", in Ghana. */
const clock = (iso: string) =>
  `${dayWord(iso.slice(0, 10))}, ${iso.slice(11, 16)}`;

interface Column {
  head: string;
  /** Set to the right, for figures. */
  right?: boolean;
  width: number;
}

/** A table that says its headings again on each page it runs on to. */
function table(paper: Paper, columns: readonly Column[]) {
  const { bold, linesOf, regular, room, rule, write } = paper;
  const starts = columns.map((_, at) =>
    columns.slice(0, at).reduce((x, one) => x + one.width, MARGIN),
  );
  const put = (
    text: string,
    at: number,
    style: { colour?: typeof INK; font?: typeof bold } = {},
  ) => {
    const { right, width } = columns[at] ?? { width: 0 };
    const x = starts[at] ?? MARGIN;
    write(text, {
      ...style,
      // A figure is never broken over two lines: a long one is set smaller.
      size: right
        ? Math.min(
            SMALL,
            (SMALL * (width - 9)) /
              (style.font ?? regular).widthOfTextAtSize(text || " ", SMALL),
          )
        : SMALL,
      ...(right ? { end: x + width - 5 } : { x: x + 5 }),
    });
  };
  const heads = () => {
    paper.page.drawRectangle({
      color: INK,
      height: 18,
      width: WIDTH,
      x: MARGIN,
      y: paper.y - 6,
    });
    columns.forEach((one, at) => {
      put(one.head, at, { colour: WHITE, font: bold });
    });
    paper.y -= 19;
  };
  return {
    heads,
    row: (cells: readonly string[], strong = false) => {
      const font = strong ? bold : regular;
      const wrapped = cells.map((cell, at) => {
        if (columns[at]?.right) return [cell];
        // Cut first: no more than four lines of it could be shown.
        const lines = linesOf(
          cell.slice(0, 300),
          (columns[at]?.width ?? 0) - 9,
          font,
          SMALL,
        );
        // A sale of forty things names the first; the Excel file has them all.
        return lines.length > 4
          ? [...lines.slice(0, 3), `${lines[3]?.slice(0, -4) ?? ""} ...`]
          : lines;
      });
      const deep = Math.max(1, ...wrapped.map((lines) => lines.length));
      room(deep * 10 + 8, heads);
      const top = paper.y;
      wrapped.forEach((lines, at) => {
        lines.forEach((line, n) => {
          paper.y = top - n * 10;
          put(line, at, { font });
        });
      });
      paper.y = top - deep * 10 + 5;
      rule();
      paper.y -= 11;
    },
  };
}

const PARTS = ["what", "who", "how", "reference", "verified"] as const;
/** How the room left by the date and the amount is shared. */
const SHARE = { how: 18, reference: 20, verified: 14, what: 34, who: 20 };

function sectionTable(
  paper: Paper,
  section: StatementSection,
  lines: readonly StatementLine[],
) {
  const { heads, timed } = STATEMENT_WORDS[section];
  const parts = PARTS.filter((part) => heads[part]);
  const [date, amount] = [timed ? 84 : 58, 70];
  const all = parts.reduce((sum, part) => sum + SHARE[part], 0);
  const sheet = table(paper, [
    { head: "Date", width: date },
    ...parts.map((part) => ({
      head: heads[part] ?? "",
      width: ((WIDTH - date - amount) * SHARE[part]) / all,
    })),
    { head: "Amount (GHS)", right: true, width: amount },
  ]);
  sheet.heads();
  for (const line of lines)
    sheet.row([
      timed ? clock(line.at) : dayWord(line.day),
      ...parts.map((part) =>
        part === "verified"
          ? line.verified
            ? "Confirmed"
            : "Recorded"
          : (line[part] ?? ""),
      ),
      line.amount === null ? "Not recorded" : figure(line.amount),
    ]);
}

const DAY_HEADS: readonly [keyof StatementDay, string][] = [
  ["purchases", "Purchases"],
  ["sales", "Sales"],
  ["confirmed", "Confirmed"],
  ["recorded", "Recorded"],
  ["failed", "Failed"],
  ["returns", "Returns"],
  ["expenses", "Expenses"],
];

export async function statementPdf(
  one: StatementDocument,
  /** The business's logo, a PNG; none when it has none or it did not come. */
  logo?: Uint8Array,
): Promise<Uint8Array> {
  const number = statementNumber(one.number);
  const paper = await openPaper(`Statement ${number}, ${one.business}`);
  const { bold, linesOf, regular, room, rule, write } = paper;
  const { credit, expenses, failed, purchases, received, returns, sales } =
    one.summary;

  // The business on the left, what this is on the right.
  const top = paper.y;
  const { contactPhone, tagline } = one.brand;
  await paper.letterhead({
    lines: [
      tagline,
      one.location,
      contactPhone && localPhone(contactPhone),
      one.tin && `TIN ${one.tin}`,
    ],
    logo,
    name: one.business,
  });
  const left = paper.y;
  paper.y = top - 18;
  write("STATEMENT", { end: RIGHT, font: bold, size: 22 });
  paper.y -= 22;
  for (const [label, value] of [
    ["Number", number],
    ["From", day(one.from)],
    ["To", day(one.to)],
    ["Made", clock(one.issuedAt)],
    ["Made by", one.issuedBy ?? ""],
  ] as const) {
    if (!value) continue;
    write(label, { colour: SOFT, end: RIGHT - 118, size: 9.5 });
    write(linesOf(value, 112, bold, 9.5)[0] ?? "", {
      end: RIGHT,
      font: bold,
      size: 9.5,
    });
    paper.y -= 15;
  }
  paper.y = Math.min(left, paper.y) - 4;
  rule(GOLD, 2.5);
  paper.y -= 18;

  // How to check it comes before anything it says.
  const { path, size } = qrPath(one.checkUrl);
  const side = 78;
  const qrTop = paper.y + 4;
  paper.page.drawSvgPath(path, {
    color: INK,
    scale: side / size,
    x: MARGIN,
    y: qrTop,
  });
  const beside = MARGIN + side + 16;
  paper.y = qrTop - 9;
  write("Check this statement", { font: bold, size: 11, x: beside });
  for (const line of [
    `Scan the code, or open ${one.checkUrl.replace(/^https?:\/\//, "").replace(/\/[^/]*$/, "")} and type ${number}. If the totals Omari shows are not the ones printed here, do not rely on this paper.`,
    one.verified
      ? "Omari has checked who owns this business."
      : "Omari had not yet checked who owns this business when this was made.",
    one.covers ? `Branches: ${one.covers}.` : "It covers all branches.",
  ].flatMap((said) => linesOf(said, RIGHT - beside, regular, 9.5))) {
    paper.y -= 13;
    write(line, { size: 9.5, x: beside });
  }
  paper.y = Math.min(qrTop - side, paper.y) - 16;

  const heading = (text: string, note?: string) => {
    const lines = note ? linesOf(note, WIDTH, regular, 9) : [];
    // Never a heading alone at the foot of a page.
    room(70 + lines.length * 12);
    paper.y -= 6;
    write(text, { font: bold, size: 13 });
    paper.y -= 15;
    for (const line of lines) {
      write(line, { colour: SOFT, size: 9 });
      paper.y -= 12;
    }
    paper.y -= 8;
  };

  heading("Payments received");
  // Side by side, each with its own total: there is no total of the two.
  const half = (WIDTH - 12) / 2;
  const boxTop = paper.y + 8;
  const ways = (verified: boolean) =>
    received.ways.filter((way) => way.verified === verified);
  const deep = Math.max(ways(true).length, ways(false).length);
  const height = 62 + deep * 13;
  for (const [at, verified] of [true, false].entries()) {
    const x = MARGIN + at * (half + 12);
    const sum = verified ? received.confirmed : received.recorded;
    paper.page.drawRectangle({
      color: PALE,
      height,
      width: half,
      x,
      y: boxTop - height,
    });
    paper.y = boxTop - 16;
    write(proofWord(verified), { font: bold, size: 9.5, x: x + 10 });
    paper.y -= 20;
    write(money(sum.amount), { font: bold, size: 16, x: x + 10 });
    paper.y -= 13;
    write(times(sum.count, "payment"), { colour: SOFT, size: 9, x: x + 10 });
    for (const way of ways(verified)) {
      paper.y -= 13;
      write(way.how, { size: 9, x: x + 10 });
      write(figure(way.amount), { end: x + half - 10, size: 9 });
    }
  }
  paper.y = boxTop - height - 16;
  for (const line of linesOf(
    STATEMENT_WORDS.received.note ?? "",
    WIDTH,
    regular,
    9,
  )) {
    write(line, { colour: SOFT, size: 9 });
    paper.y -= 12;
  }
  paper.y -= 8;

  heading("Everything else in these days");
  const facts = table(paper, [
    { head: "", width: 240 },
    { head: "How many", right: true, width: 120 },
    { head: "Amount (GHS)", right: true, width: WIDTH - 360 },
  ]);
  facts.heads();
  const say = (label: string, count: null | number, amount: null | string) => {
    facts.row([
      label,
      count === null ? "" : count.toLocaleString("en-GH"),
      amount === null ? "" : figure(amount),
    ]);
  };
  say("Purchases", purchases.count, purchases.amount);
  if (purchases.paid !== "0")
    say("Paid to suppliers on the day the goods came", null, purchases.paid);
  if (purchases.unpriced > 0)
    say("Deliveries with a cost not written down", purchases.unpriced, null);
  say("Sales", sales.count, sales.amount);
  if (sales.onCredit !== "0")
    say("Of that, sold on credit", null, sales.onCredit);
  if (sales.tax !== "0") say("Of that, tax", null, sales.tax);
  say("Payments that failed", failed.count, failed.amount);
  say("Returns", returns.count, returns.amount);
  if (returns.moneyBack !== "0")
    say("Of that, money handed back", null, returns.moneyBack);
  say("Expenses", expenses.count, expenses.amount);
  if (credit) {
    say("Credit paid back by customers", null, credit.paidBack);
    if (credit.writtenOff !== "0")
      say("Credit written off", null, credit.writtenOff);
    say(`Owed by customers at the end of ${day(one.to)}`, null, credit.owed);
  }

  if (one.lines) {
    for (const section of STATEMENT_SECTIONS) {
      if (section === "credit" && !credit) continue;
      const { empty, note, title } = STATEMENT_WORDS[section];
      const lines = one.lines[section];
      heading(title, lines.length > 0 ? note : empty);
      if (lines.length > 0) sectionTable(paper, section, lines);
      paper.y -= 10;
    }
  } else {
    heading(
      "Day by day",
      "There are too many records in these days to print each one. The Excel file of this statement has every line. Confirmed and recorded are payments received.",
    );
    const width = (WIDTH - 58) / DAY_HEADS.length;
    const sheet = table(paper, [
      { head: "Day", width: 58 },
      ...DAY_HEADS.map(([, head]) => ({ head, right: true, width })),
    ]);
    sheet.heads();
    for (const row of one.days ?? [])
      sheet.row([
        dayWord(row.day),
        ...DAY_HEADS.map(([key]) => figure(row[key])),
      ]);
  }
  return paper.finish(`Statement ${number}`);
}
