"use client";

import { useSyncExternalStore } from "react";

// Tailwind's default viewport breakpoints, in pixels. Used only for
// viewport-anchored chrome (sheet versus dialog, filter drawer); layout
// inside the shell sizes by container query instead.
const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
} as const;

export type Breakpoint = keyof typeof BREAKPOINTS;

function subscribeTo(query: string) {
  return (onChange: () => void) => {
    const mql = window.matchMedia(query);
    mql.addEventListener("change", onChange);
    return () => {
      mql.removeEventListener("change", onChange);
    };
  };
}

// True when the viewport is narrower than the breakpoint. The server
// snapshot is false so the desktop arrangement renders first and the client
// corrects without a state update in an effect.
export function useBelow(breakpoint: Breakpoint): boolean {
  const query = `(max-width: ${String(BREAKPOINTS[breakpoint] - 1)}px)`;
  return useSyncExternalStore(
    subscribeTo(query),
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useBelowSm() {
  return useBelow("sm");
}

export function useBelowMd() {
  return useBelow("md");
}

export function useBelowLg() {
  return useBelow("lg");
}
