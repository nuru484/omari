import { expect, test } from "vitest";

import { forgetAnswers, keepAnswer, lastAnswer } from "./kept";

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
