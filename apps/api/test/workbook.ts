import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A workbook's cells by sheet, read by a program that is not ours. */
export function readWorkbook(file: Buffer): Record<string, string[][]> {
  const at = join(mkdtempSync(join(tmpdir(), "omari-")), "history.xlsx");
  writeFileSync(at, file);
  const script = `
import json, sys, zipfile, xml.etree.ElementTree as X
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
for n in z.namelist(): X.fromstring(z.read(n))
N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
names = [s.get("name") for s in X.fromstring(z.read("xl/workbook.xml")).iter(N + "sheet")]
print(json.dumps({name: [["".join(c.itertext()) for c in row] for row in X.fromstring(z.read(f"xl/worksheets/sheet{i + 1}.xml")).iter(N + "row")] for i, name in enumerate(names)}))`;
  return JSON.parse(
    execFileSync("python3", ["-I", "-c", script, at], { encoding: "utf8" }),
  ) as Record<string, string[][]>;
}
