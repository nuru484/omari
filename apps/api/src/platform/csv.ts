/**
 * Reads CSV as spreadsheets write it (RFC 4180): fields in quotes may hold
 * commas, line breaks and doubled quotes; lines end in CRLF or LF; a file
 * from Excel may start with a byte-order mark. Every row comes back, blank
 * ones included, so a row's place in the list is its line in the sheet.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  for (let at = 0; at < source.length; at++) {
    const char = source.charAt(at);
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[at + 1] === '"') {
        field += '"';
        at++;
      } else quoted = false;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[at + 1] === "\n") at++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** One CSV line from its fields, quoting whatever needs it. */
export const csvLine = (fields: readonly string[]): string =>
  fields
    .map((field) =>
      /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field,
    )
    .join(",");

/** A field as a spreadsheet may safely open it: nothing it would run as a formula. */
export const plainCell = (text: string): string =>
  /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
