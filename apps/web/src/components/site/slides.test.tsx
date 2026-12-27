import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Slides } from "./slides";

const scrollTo = vi.fn();
let calm = false;

beforeEach(() => {
  vi.useFakeTimers();
  calm = false;
  scrollTo.mockClear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce") && calm,
  }));
  Element.prototype.scrollTo = scrollTo;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (moves: boolean) =>
  render(
    <Slides label="Shops" itemClassName="" moves={moves}>
      <p>One</p>
      <p>Two</p>
    </Slides>,
  );
const wait = () => {
  act(() => {
    vi.advanceTimersByTime(4100);
  });
};

it("goes on by itself until it is stopped", () => {
  show(true);
  wait();
  expect(scrollTo).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Stop moving" }));
  wait();
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it("stays still unless asked to move, and for whoever wants less motion", () => {
  const { unmount } = show(false);
  wait();
  unmount();
  calm = true;
  show(true);
  wait();
  expect(scrollTo).not.toHaveBeenCalled();
});
