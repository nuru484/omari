import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { shapeAt } from "./page-skeletons";

const APP = join(import.meta.dirname, "../app");
const ID = "01a044d1-abbb-7571-99e6-19b7705b92e2";

/** The address of every page under a folder that draws something itself. */
const pagesUnder = (folder: string) =>
  readdirSync(join(APP, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith("page.tsx"))
    .filter(
      (file) =>
        !readFileSync(join(APP, folder, file), "utf8").includes("redirect("),
    )
    .map((file) => file.split("/").slice(0, -1))
    .filter((parts) => parts.length > 0)
    .map((parts) =>
      parts.map((part) =>
        part === "[name]" ? "sales" : part.startsWith("[") ? ID : part,
      ),
    );

describe("the loading shape of a page", () => {
  it.each([
    ["business", "(owner)/app/(signed-in)/b/[businessId]"],
    ["console", "(console)/console/(signed-in)"],
  ] as const)("is its own, for every page of the %s", (side, folder) => {
    const pages = pagesUnder(folder);
    expect(pages.length).toBeGreaterThan(20);
    expect(
      pages.filter((parts) => !shapeAt(side, parts)).map((p) => p.join("/")),
    ).toEqual([]);
  });
});
