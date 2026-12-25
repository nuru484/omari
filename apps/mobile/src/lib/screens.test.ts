import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "vitest";

const app = path.join(import.meta.dirname, "../app");

// A screen the root layout does not name is open to everyone, and the
// router may choose it as the first screen: the kit page once greeted a
// signed-out person that way.
test("every screen is named in one of the root layout's guarded sets", () => {
  const layout = readFileSync(path.join(app, "_layout.tsx"), "utf8");
  const screens = readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && !file.endsWith("_layout.tsx"))
    .map((file) => file.replaceAll(path.sep, "/").replace(/\.tsx$/, ""))
    // The tabs are one screen to the root layout; each is named in its own.
    .filter((name) => !name.startsWith("(tabs)/"));
  expect(screens.length).toBeGreaterThan(40);
  expect(screens.filter((name) => !layout.includes(`"${name}"`))).toEqual([]);
});

test("every tab is named in the tabs' layout, and the root layout guards them as one", () => {
  const tabs = path.join(app, "(tabs)");
  const layout = readFileSync(path.join(tabs, "_layout.tsx"), "utf8");
  const names = readdirSync(tabs)
    .filter((file) => file !== "_layout.tsx")
    .map((file) => file.replace(/\.tsx$/, ""));
  expect(names.filter((name) => !layout.includes(`name="${name}"`))).toEqual(
    [],
  );
  expect(readFileSync(path.join(app, "_layout.tsx"), "utf8")).toContain(
    '"(tabs)"',
  );
});
