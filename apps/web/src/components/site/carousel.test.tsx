import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Carousel } from "./carousel";

const WIDTH = 100;

beforeEach(() => {
  // Less motion, so each move lands at once.
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect = vi.fn();
      observe = vi.fn();
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
    function (this: HTMLElement) {
      return [...(this.parentElement?.children ?? [])].indexOf(this) * WIDTH;
    },
  );
});
afterEach(() => {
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
  const press = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
  };
  return { at, press };
};

it("brings the next card when the wait is over, and goes round", () => {
  const { at } = show();
  const places = [1, 2, 3, 4].map(() => {
    // The name React listens for where, as in jsdom, animations are unknown.
    fireEvent(
      screen.getByTestId("wait"),
      new Event("webkitAnimationEnd", { bubbles: true }),
    );
    return at();
  });
  expect(places).toEqual([1, 2, 0, 1]);
});

it("goes back from the first card to the last, and straight to any", () => {
  const { at, press } = show();
  press("Previous");
  expect(at()).toBe(2);
  press("Show One");
  expect(at()).toBe(0);
  press("Show Three");
  expect(at()).toBe(2);
});

it("stops when told to, and offers each card once to the keyboard", () => {
  const { press } = show();
  expect(screen.getByTestId("wait").className).toBe("site-reel-wait");
  press("Stop moving");
  expect(screen.getByTestId("wait").className).toBe("");
  expect(screen.getAllByRole("link")).toHaveLength(3);
});
