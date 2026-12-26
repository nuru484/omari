/**
 * UI-SPEC 3.1: the brand's gold and black. Gold is what you can press,
 * with black words on it; green, amber and red
 * carry the money story and are never borrowed for decoration. Light only,
 * for sunlight. A card casts one soft shadow and carries no border.
 */
export const color = {
  bg: "#F3F2EF",
  surface: "#FFFFFF",
  text: "#1A1A1A",
  muted: "#5C5850",
  /** An example in an empty box: plainly not something typed. */
  hint: "#B0AA9C",
  line: "#E7E1D2",
  primary: "#F0A30A",
  primarySoft: "#FEF2D3",
  /** Words and small marks in gold: the primary is too light to read as text. */
  link: "#875400",
  /** The pale gold of the public site's blocks, behind an icon or a figure. */
  leaf: "#FBE3AC",
  /** The hero surface. */
  primaryDeep: "#1A1A1A",
  /** A button while it is pressed. */
  primaryPressed: "#D48C00",
  onPrimary: "#1A1A1A",
  /** Words on the hero, on Paid and on danger. */
  onDark: "#FFFFFF",
  paid: "#067647",
  paidSoft: "#DCFAE6",
  waiting: "#B54708",
  waitingSoft: "#FFEAD9",
  danger: "#B42318",
  dangerSoft: "#FEE4E2",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** Controls, the cards that hold them, and the top of sheets. */
export const radius = { control: 4, card: 4, sheet: 16 } as const;
/** The faint edge a card casts on the page: enough to lift it, no more. */
export const raised = {
  boxShadow: "0px 1px 2px rgba(0, 0, 0, 0.05)",
} as const;
/** The smallest thing a thumb is asked to hit. */
export const touch = 48;
export const font = {
  small: 14,
  body: 16,
  section: 18,
  title: 24,
  hero: 40,
} as const;
