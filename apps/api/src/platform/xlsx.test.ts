import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { expect, it, vi } from "vitest";

import { type Cell, type Sheet, workbook } from "./xlsx";

/** The whole file, from rows given a few at a time. */
async function made(
  sheets: readonly Sheet[],
  given: readonly [string, readonly (readonly Cell[])[]][],
  maxRows?: number,
): Promise<Buffer> {
  const { body, length } = await workbook(
    sheets,
    async (add) => {
      for (const [name, rows] of given) await add(name, rows);
    },
    maxRows,
  );
  const file = Buffer.concat(await body.toArray());
  expect(file.length).toBe(length);
  return file;
}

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

it("goes on in a second sheet when one is full, and loses no row", async () => {
  const sheet = (name: string) => ({ head: ["N"], name, widths: [9] });
  const parts = partsOf(
    await made(
      [sheet("Sales"), sheet("Money")],
      [
        ["Sales", [[1]]],
        ["Money", [[9]]],
        ["Sales", [[2], [3]]],
      ],
      3,
    ),
  );
  expect(parts.get("xl/workbook.xml")).toMatch(
    /"Sales".*"Sales 2".*r:id="r3".*"Money"/,
  );
  expect(parts.get("xl/worksheets/sheet1.xml")).toMatch(/<v>1<.*<v>2</);
  expect(parts.get("xl/worksheets/sheet3.xml")).toMatch(/>N<.*<v>3</);
});

it("leaves nothing on the disk when the rows cannot be read", async () => {
  const folder = mkdtempSync(join(tmpdir(), "omari-zip-test-"));
  vi.stubEnv("TMPDIR", folder);
  await expect(
    workbook([{ head: ["N"], name: "S", widths: [9] }], () =>
      Promise.reject(new Error("database gone")),
    ),
  ).rejects.toThrow("database gone");
  const stopped = await workbook(
    [{ head: ["N"], name: "S", widths: [9] }],
    () => Promise.resolve(),
  );
  stopped.body.destroy();
  await expect.poll(() => readdirSync(folder)).toEqual([]);
  vi.unstubAllEnvs();
});

it("writes money exactly, and words as words whatever is in them", async () => {
  const page = partsOf(
    await made(
      [{ head: ["A"], name: "S", widths: [9] }],
      [
        [
          "S",
          [
            [{ pesewas: -5n }, { pesewas: 9007199254740993n }],
            ["=1+1 <b>\u0001"],
            [new Date("2026-12-26T12:00:00.000Z"), null],
          ],
        ],
      ],
    ),
  ).get("xl/worksheets/sheet1.xml");
  expect(page).toContain("<v>-0.05</v>");
  expect(page).toContain("<v>90071992547409.93</v>");
  expect(page).toContain(
    't="inlineStr"><is><t xml:space="preserve">=1+1 &lt;b&gt;</t>',
  );
  expect(page).toContain("<v>46382.50000000</v>");
});
