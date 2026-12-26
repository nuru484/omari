import { zipOf } from "./zip";

/** A cell: words, an amount in pesewas, a day and time, or a plain count. */
export type Cell = Date | null | number | string | { pesewas: bigint };

export interface Sheet {
  /** Repeated at the top of every part of a sheet too long for one. */
  head: readonly string[];
  name: string;
  rows: readonly (readonly Cell[])[];
  widths: readonly number[];
}

/** The most rows Excel opens in one sheet, its heading included. */
const MAX_ROWS = 1_048_576;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const PART = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const words = (text: string): string =>
  text
    // Control characters are not allowed in XML at all, even escaped.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** Pesewas as cedis, exactly: never through a floating point number. */
function cedis(pesewas: bigint): string {
  const size = pesewas < 0n ? -pesewas : pesewas;
  return `${pesewas < 0n ? "-" : ""}${String(size / 100n)}.${String(size % 100n).padStart(2, "0")}`;
}

// The styles below by number: 1 a heading, 2 an amount, 3 a day and time.
function cell(value: Cell): string {
  if (value === null || value === "") return "<c/>";
  if (typeof value === "number") return `<c><v>${String(value)}</v></c>`;
  if (value instanceof Date)
    // Days since 30 December 1899. Ghana keeps UTC all year.
    return `<c s="3"><v>${(value.getTime() / 86_400_000 + 25_569).toFixed(8)}</v></c>`;
  if (typeof value === "object")
    return `<c s="2"><v>${cedis(value.pesewas)}</v></c>`;
  // Words are held as words, so nothing typed by a customer runs as a formula.
  return `<c t="inlineStr"><is><t xml:space="preserve">${words(value)}</t></is></c>`;
}

const page = (sheet: Sheet): string =>
  [
    `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`,
    ...sheet.widths.map(
      (width, at) =>
        `<col min="${String(at + 1)}" max="${String(at + 1)}" width="${String(width)}" customWidth="1"/>`,
    ),
    "</cols><sheetData><row>",
    ...sheet.head.map(
      (title) => `<c s="1" t="inlineStr"><is><t>${words(title)}</t></is></c>`,
    ),
    "</row>",
    ...sheet.rows.map((row) => `<row>${row.map(cell).join("")}</row>`),
    "</sheetData></worksheet>",
  ].join("");

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="d mmm yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFEFC7"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`;

/**
 * An Excel workbook. A sheet longer than Excel can open goes on in a
 * second one, "Sales 2", and so on.
 */
export function workbook(sheets: readonly Sheet[], maxRows = MAX_ROWS): Buffer {
  const room = maxRows - 1;
  const parts = sheets.flatMap((sheet) =>
    Array.from(
      { length: Math.max(1, Math.ceil(sheet.rows.length / room)) },
      (_, at) => ({
        ...sheet,
        name: at === 0 ? sheet.name : `${sheet.name} ${String(at + 1)}`,
        rows: sheet.rows.slice(at * room, (at + 1) * room),
      }),
    ),
  );
  const each = (made: (n: string, part: Sheet) => string) =>
    parts.map((part, at) => made(String(at + 1), part)).join("");
  return zipOf([
    {
      name: "[Content_Types].xml",
      text: `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${PART}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${PART}.worksheet+xml"/>`)}</Types>`,
    },
    {
      name: "_rels/.rels",
      text: `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="r1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      text: `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets>${each((n, part) => `<sheet name="${words(part.name)}" sheetId="${n}" r:id="r${n}"/>`)}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      text: `${XML}<Relationships xmlns="${PACKAGE}/relationships">${each((n) => `<Relationship Id="r${n}" Type="${RELS}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="s" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "xl/styles.xml", text: STYLES },
    ...parts.map((part, at) => ({
      name: `xl/worksheets/sheet${String(at + 1)}.xml`,
      text: page(part),
    })),
  ]);
}
