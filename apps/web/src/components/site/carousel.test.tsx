import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Carousel } from "./carousel";

const WIDTH = 100;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private seen: (entries: object[]) => void) {}
      disconnect = vi.fn();
      observe = () => {
        this.seen([{ isIntersecting: true }]);
      };
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
    function (this: HTMLElement) {
      return [...(this.parentElement?.children ?? [])].indexOf(this) * WIDTH;
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = () => {
  const { container } = render(
    <Carousel label="Shops" names={["One", "Two", "Three"]} itemClassName="">
      <a href="/1">1</a>
      <a href="/2">2</a>
      <a href="/3">3</a>
    </Carousel>,
  );
  const row = container.querySelector("ul");
  if (!row) throw new Error("no row");
  const at = () => {
    fireEvent.scroll(row);
    return row.scrollLeft / WIDTH;
  };
  /** Lets time pass: a wait, then a glide. */
  const pass = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
    return at();
  };
  return { at, group: screen.getByRole("group"), pass };
};

it("brings the next card when the wait is over, and goes round without an end", () => {
  const { pass } = show();
  expect([1, 2, 3, 4].map(() => pass(6000))).toEqual([1, 2, 0, 1]);
});

it("stands still while the pointer is over it, and goes on after", () => {
  const { group, pass } = show();
  fireEvent.pointerEnter(group, { pointerType: "mouse" });
  expect(pass(30_000)).toBe(0);
  fireEvent.pointerLeave(group);
  expect(pass(6000)).toBe(1);
});

it("goes to the card of the dot pressed, and has no other control", () => {
  const { pass } = show();
  expect(
    screen.getAllByRole("button").map((one) => one.getAttribute("aria-label")),
  ).toEqual(["Show One", "Show Two", "Show Three"]);
  fireEvent.click(screen.getByRole("button", { name: "Show Three" }));
  expect(pass(1000)).toBe(2);
  expect(screen.getAllByRole("link")).toHaveLength(3);
});
