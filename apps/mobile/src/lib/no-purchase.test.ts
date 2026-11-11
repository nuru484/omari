import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Nothing in the app links to or offers buying Omari's own services (design
 * 11.5, A7): SMS credits and the plan are bought on the web only, since app
 * store rules on digital purchases are a real risk. The phone may show an
 * SMS balance and say mobile money is off; it never calls or opens what buys.
 */
const SOURCE = join(__dirname, "..");
const BUYING = [
  /sms-credits\/purchases/,
  /\/subscription\b/,
  /\/plan\b/,
  /\bbuy (sms )?credits\b/i,
];

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

describe("the app", () => {
  it("never calls or opens a way to buy credits or a plan", () => {
    const found = files(SOURCE).flatMap((path) => {
      const text = readFileSync(path, "utf8");
      return BUYING.filter((pattern) => pattern.test(text)).map(
        (pattern) => `${path.slice(SOURCE.length)}: ${String(pattern)}`,
      );
    });
    expect(found).toEqual([]);
  });
});
