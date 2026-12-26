import { inflateRawSync } from "node:zlib";
import { expect, it } from "vitest";

import { workbook } from "./xlsx";

/** The parts of the file by name, read back from its local headers. */
function partsOf(file: Buffer): Map<string, string> {
  const parts = new Map<string, string>();
  for (let at = 0; file.readUInt32LE(at) === 0x04034b50;) {
    const size = file.readUInt32LE(at + 18);
    const title = at + 30 + file.readUInt16LE(at + 26);
    parts.set(
      file.toString("utf8", at + 30, title),
      inflateRawSync(file.subarray(title, title + size)).toString("utf8"),
    );
    at = title + size;
  }
  return parts;
}

it("goes on in a second sheet when one is full, and loses no row", () => {
  const parts = partsOf(
    workbook(
      [{ head: ["N"], name: "Sales", rows: [[1], [2], [3]], widths: [9] }],
      3,
    ),
  );
  expect(parts.get("xl/workbook.xml")).toMatch(/"Sales".*"Sales 2"/);
  expect(parts.get("xl/worksheets/sheet1.xml")).toMatch(/<v>1<.*<v>2</);
  expect(parts.get("xl/worksheets/sheet2.xml")).toMatch(/>N<.*<v>3</);
});

it("writes money exactly, and words as words whatever is in them", () => {
  const page = partsOf(
    workbook([
      {
        head: ["A"],
        name: "S",
        rows: [
          [{ pesewas: -5n }, { pesewas: 9007199254740993n }],
          ["=1+1 <b>\u0001"],
          [new Date("2026-12-26T12:00:00.000Z"), null],
        ],
        widths: [9],
      },
    ]),
  ).get("xl/worksheets/sheet1.xml");
  expect(page).toContain("<v>-0.05</v>");
  expect(page).toContain("<v>90071992547409.93</v>");
  expect(page).toContain(
    't="inlineStr"><is><t xml:space="preserve">=1+1 &lt;b&gt;</t>',
  );
  expect(page).toContain("<v>46382.50000000</v>");
});
