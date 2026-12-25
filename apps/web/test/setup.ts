import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no matchMedia; the kit and next-themes ask it for the width and
// the colour scheme. Nothing matches: a desk-width, light-scheme browser.
// next-themes still listens through the old addListener. A file on the node
// environment renders as the server and has no window.
const noop = () => undefined;
const mediaQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: noop,
  removeEventListener: noop,
  addListener: noop,
  removeListener: noop,
  dispatchEvent: () => false,
});
if (typeof window !== "undefined") {
  window.matchMedia = mediaQuery;
  // jsdom lays nothing out; the code field asks what sits beside it when it
  // looks for a password manager's badge. Nothing does.
  document.elementFromPoint = () => null;
}

afterEach(cleanup);

// Nor is anything ever scrolled into view.
globalThis.IntersectionObserver = class {
  root = null;
  rootMargin = "";
  scrollMargin = "";
  thresholds = [];
  disconnect = noop;
  observe = noop;
  takeRecords = () => [];
  unobserve = noop;
};
