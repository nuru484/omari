import { beforeEach, expect, test } from "vitest";

import { testDb } from "../../test/node-db";
import { forgetAnswers, keepAnswer, lastAnswer, openAnswers } from "./kept";

beforeEach(forgetAnswers);

test("the last answer is kept, the oldest go first, and signing out leaves none", () => {
  keepAnswer("offers|a", 1);
  keepAnswer("offers|a", 2);
  expect(lastAnswer("offers|a")).toBe(2);
  for (let at = 0; at < 100; at += 1) keepAnswer(`search|${String(at)}`, at);
  expect(lastAnswer("offers|a")).toBeUndefined();
  expect(lastAnswer("search|0")).toBe(0);
  forgetAnswers();
  expect(lastAnswer("search|99")).toBeUndefined();
});

/** The app closed and opened again: memory is gone, the store is not. */
async function reopened() {
  const { vi } = await import("vitest");
  vi.resetModules();
  return import("./kept");
}

test("an answer is there when the app is opened again, for the same person only", async () => {
  const db = await testDb();
  await openAnswers(db, "ama|1");
  keepAnswer("sales|a", { sales: [{ total: "100" }], day: null });
  keepAnswer("odd|a", { total: 5n });
  keepAnswer("odd|b", { at: new Date() });
  await new Promise((done) => setTimeout(done, 0));

  const again = await reopened();
  await again.openAnswers(db, "ama|1");
  expect(again.lastAnswer("sales|a")).toEqual({
    sales: [{ total: "100" }],
    day: null,
  });
  // What JSON would change is never handed back changed.
  expect(again.lastAnswer("odd|a")).toBeUndefined();
  expect(again.lastAnswer("odd|b")).toBeUndefined();

  const other = await reopened();
  await other.openAnswers(db, "kofi|1");
  expect(other.lastAnswer("sales|a")).toBeUndefined();
  expect(await db.all("SELECT key FROM answers")).toEqual([]);
});

test("signing out deletes them, even while they were being read", async () => {
  const db = await testDb();
  await openAnswers(db, "ama|1");
  keepAnswer("sales|a", 1);
  await new Promise((done) => setTimeout(done, 0));
  const opening = openAnswers(db, "ama|1");
  forgetAnswers();
  await opening;
  expect(lastAnswer("sales|a")).toBeUndefined();
  expect(await db.all("SELECT key FROM answers")).toEqual([]);
});
