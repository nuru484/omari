"use client";

import { useSyncExternalStore } from "react";

const MOBILE_BREAKPOINT = 768;

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(
    `(max-width: ${String(MOBILE_BREAKPOINT - 1)}px)`,
  );
  mql.addEventListener("change", onChange);
  return () => {
    mql.removeEventListener("change", onChange);
  };
}

// Server snapshot is "not mobile" so the shell renders its desktop chrome
// during SSR and corrects itself on the client without a setState in an
// effect.
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.innerWidth < MOBILE_BREAKPOINT,
    () => false,
  );
}
