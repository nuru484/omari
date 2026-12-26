import { expect, it } from "vitest";

import { freshNotice, noticePath, since } from "./notices";

it("opens each kind of page where the app has it, and nothing where it does not", () => {
  expect(noticePath("sales/a1")).toBe("/sale/a1");
  expect(noticePath("stock/transfers/t1")).toBe("/manage/stock-transfer?id=t1");
  expect(noticePath("stock")).toBe("/manage/stock?low=1");
  expect(noticePath("help")).toBe("/support");
  expect(noticePath("plan")).toBeNull();
  expect(noticePath("devices")).toBeNull();
  expect(noticePath(null)).toBeNull();
});

it("says how long ago in a word or two", () => {
  const now = new Date("2026-12-26T12:00:00.000Z");
  expect(since("2026-12-26T11:59:40.000Z", now)).toBe("now");
  expect(since("2026-12-26T11:15:00.000Z", now)).toBe("45 min");
  expect(since("2026-12-26T02:00:00.000Z", now)).toBe("10 h");
  expect(since("2026-12-24T11:00:00.000Z", now)).toBe("2 days");
});

it("says a new one once, and nothing on the first look", () => {
  const one = {
    body: "",
    createdAt: "",
    id: "b",
    kind: "",
    link: null,
    read: false,
    title: "",
  };
  expect(freshNotice(undefined, [one])).toBeNull();
  expect(freshNotice("a", [one])).toBe(one);
  expect(freshNotice("b", [one])).toBeNull();
  expect(freshNotice("a", [{ ...one, read: true }])).toBeNull();
  expect(freshNotice("", [])).toBeNull();
});
