/**
 * UI-SPEC 3.1: the app's look, after Grey's (owner, 26 Dec 2026), measured
 * from its screens, with Omari's gold and black where Grey is blue. White
 * pages for lists and forms, pale grey ones for cards and details; thin
 * borders, no shadows, and one gold button. Green, amber and red carry the
 * money story and are never borrowed for decoration. Light only.
 */
export const color = {
  /** Behind cards and details. A page of a list or a form is `surface`. */
  bg: "#F6F6F8",
  surface: "#FFFFFF",
  text: "#101114",
  muted: "#626978",
  /** Small capitals over a section. */
  caps: "#6B7386",
  /** An example in an empty box: plainly not something typed. */
  hint: "#AEB4C0",
  line: "#E6E8ED",
  /** The edge of a box to type in or press. */
  edge: "#D6D9E0",
  /** Behind initials and icons, and a chip nobody has chosen. */
  quiet: "#F2F3F6",
  /** A button or a box that cannot be used now. */
  off: "#E3E5EB",
  offText: "#9BA2B1",
  primary: "#F0A30A",
  primarySoft: "#FEF4DC",
  /** Words and small marks in gold: the primary is too light to read as text. */
  link: "#8A5600",
  /** The pale gold behind an icon or a figure. */
  leaf: "#FBE3AC",
  /** The one dark surface. */
  primaryDeep: "#121316",
  /** A button while it is pressed. */
  primaryPressed: "#D99308",
  onPrimary: "#101114",
  /** Words on the dark surface, on Paid and on danger. */
  onDark: "#FFFFFF",
  paid: "#067647",
  paidSoft: "#E3F8EA",
  waiting: "#B54708",
  waitingSoft: "#FFF0E3",
  danger: "#B42318",
  dangerSoft: "#FEECEB",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** Boxes and buttons, the cards that hold them, and the top of sheets. */
export const radius = { control: 10, card: 12, sheet: 26 } as const;
/** The smallest thing a thumb is asked to hit. */
export const touch = 48;
export const font = {
  small: 13,
  body: 15,
  section: 16,
  title: 24,
  hero: 34,
} as const;
