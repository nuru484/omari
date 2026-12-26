import { useSyncExternalStore } from "react";

/** How many rows a page of a list may show. */
export const PAGE_SIZES = [10, 25, 50, 100] as const;
const USUAL = 25;
const KEY = "omari.rows";

const listeners = new Set<() => void>();
const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => {
    listeners.delete(heard);
  };
};
const kept = (): number => {
  const size = Number(window.localStorage.getItem(KEY));
  return PAGE_SIZES.some((one) => one === size) ? size : USUAL;
};

export function setPageSize(size: number): void {
  window.localStorage.setItem(KEY, String(size));
  for (const heard of listeners) heard();
}

/** The rows a page this browser's reader chose, the same for every list. */
export const usePageSize = (): number =>
  useSyncExternalStore(subscribe, kept, () => USUAL);
