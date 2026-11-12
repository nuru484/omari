/**
 * UI-SPEC 3.1. One primary for what you can press; green, amber and red
 * carry the money story and are never borrowed for decoration. Light only,
 * for sunlight. No shadows: depth comes from borders and background.
 */
export const color = {
  bg: "#F4F6F8",
  surface: "#FFFFFF",
  text: "#0F1729",
  muted: "#55606E",
  line: "#DCE1E7",
  primary: "#27348B",
  primarySoft: "#E8EAF7",
  /** The hero surface: deeper than the primary, so a button beside it still stands out. */
  primaryDeep: "#141B52",
  onPrimary: "#FFFFFF",
  paid: "#067647",
  paidSoft: "#DCFAE6",
  waiting: "#B54708",
  waitingSoft: "#FEF0C7",
  danger: "#B42318",
  dangerSoft: "#FEE4E2",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** One soft system: controls, the cards that hold them, and the top of sheets. */
export const radius = { control: 12, card: 16, sheet: 20 } as const;
/** The smallest thing a thumb is asked to hit. */
export const touch = 48;
export const font = {
  small: 14,
  body: 16,
  section: 18,
  title: 24,
  hero: 40,
} as const;
