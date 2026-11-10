"use client";

import type { FocusEvent } from "react";
import { useSyncExternalStore } from "react";

// How much of the window the on-screen keyboard covers, in pixels: the
// difference between the layout viewport and the visual viewport, which
// shrinks when the keyboard rises. Browsers that resize the layout viewport
// for the keyboard report zero here, and the fixed overlays follow the
// layout viewport on their own; the rest, iOS Safari above all, keep the
// layout viewport whole and only the visual one shrinks, so the overlays
// have to be told.
export function keyboardInset(
  windowHeight: number,
  viewportHeight: number,
  viewportOffsetTop: number,
): number {
  const inset = Math.round(windowHeight - viewportHeight - viewportOffsetTop);
  // A shrinking address bar moves the visual viewport by a few dozen
  // pixels; only a keyboard takes a real share of the screen.
  return inset >= KEYBOARD_MIN_PX ? inset : 0;
}

export const KEYBOARD_MIN_PX = 120;

const subscribe = (onChange: () => void) => {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  viewport.addEventListener("resize", onChange);
  viewport.addEventListener("scroll", onChange);
  return () => {
    viewport.removeEventListener("resize", onChange);
    viewport.removeEventListener("scroll", onChange);
  };
};

const read = () => {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  return keyboardInset(window.innerHeight, viewport.height, viewport.offsetTop);
};

/** The keyboard's height while it is up, else zero. */
export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribe, read, () => 0);
}

const TYPING_TARGET = "input, textarea, select, [contenteditable=true]";

// Delay before the focused control is scrolled into view, so the scroll
// happens once the keyboard has finished rising and the overlay has taken
// its shorter height, not against the geometry from before.
export const REVEAL_DELAY_MS = 250;

/**
 * A focus handler for an overlay that scrolls internally: once the keyboard
 * is up, the control being typed in is brought to the middle of what is
 * left of the screen, so it is never behind the keys.
 */
export function revealOnFocus(event: FocusEvent<HTMLElement>): void {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches(TYPING_TARGET))
    return;
  window.setTimeout(() => {
    // A quarter of a second is long enough for the overlay to close, or the
    // page itself to go, so the control's own document is what is asked
    // rather than whatever document is current when the timer fires.
    const owner = target.ownerDocument;
    if (!target.isConnected || owner.activeElement !== target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }, REVEAL_DELAY_MS);
}
