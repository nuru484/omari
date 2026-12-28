/**
 * UI-SPEC 3.1: the app's look, after Grey's (owner, 26 Dec 2026), measured
 * from its screens, with Omari's gold and black where Grey is blue. White
 * pages for lists and forms, pale grey ones for cards and details; thin
 * borders, no shadows, and one gold button. Green, amber and red carry the
 * money story and are never borrowed for decoration.
 */
export const LIGHT = {
  /** Behind cards and details. A page of a list or a form is `surface`. */
  bg: "#F6F6F8",
  surface: "#FFFFFF",
  /** A card that stands on a white page. */
  raised: "#FCFCFD",
  text: "#101114",
  /** The name over a box. */
  label: "#3D424D",
  muted: "#626978",
  /** Small capitals over a section. */
  caps: "#6B7386",
  /** An example in an empty box: plainly not something typed. */
  hint: "#AEB4C0",
  line: "#E6E8ED",
  /** The edge of a box to type in or press. */
  edge: "#D6D9E0",
  /** The edge of a tick or a dashed line, which has nothing else to show it. */
  edgeStrong: "#A9B0BD",
  /** Behind initials and icons, and a chip nobody has chosen. */
  quiet: "#F2F3F6",
  /** The disc behind a person's initials. */
  disc: "#E6E8EE",
  /** What stands where words will be while they load. */
  skeleton: "#ECEDF1",
  /** A button or a box that cannot be used now. */
  off: "#E3E5EB",
  offText: "#9BA2B1",
  /** A chip that is chosen, a count, a toast: the page turned over. */
  strong: "#101114",
  onStrong: "#FFFFFF",
  primary: "#F0A30A",
  primarySoft: "#FEF4DC",
  /** A row or a tile that is new or picked, against its page. */
  primaryFaint: "#FFFBF1",
  /** Words and small marks in gold: the primary is too light to read as text. */
  link: "#8A5600",
  /** The pale gold behind an icon or a figure. */
  leaf: "#FBE3AC",
  /** The dark surface in either theme, and behind the camera. */
  primaryDeep: "#121316",
  /** A button while it is pressed. */
  primaryPressed: "#D99308",
  onPrimary: "#101114",
  /** Words on the dark surface, on Paid and on danger. */
  onDark: "#FFFFFF",
  paid: "#067647",
  paidSoft: "#E3F8EA",
  /** The whole Paid screen, and a red badge: the same in either theme. */
  paidFill: "#067647",
  dangerFill: "#B42318",
  waiting: "#B54708",
  waitingSoft: "#FFF0E3",
  danger: "#B42318",
  dangerSoft: "#FEECEB",
};
export type Palette = typeof LIGHT;

/** The web's dark theme on the phone: the same greys, gold and money colours. */
export const DARK: Palette = {
  bg: "#0E0F12",
  surface: "#17191D",
  raised: "#1D1F24",
  text: "#F3F4F7",
  label: "#C9CDD6",
  muted: "#A9AFBC",
  caps: "#9AA1AF",
  hint: "#737B89",
  line: "#2A2D34",
  edge: "#424650",
  edgeStrong: "#737B89",
  quiet: "#24272D",
  disc: "#2F333B",
  skeleton: "#24272D",
  off: "#24272D",
  offText: "#737B89",
  strong: "#F3F4F7",
  onStrong: "#101114",
  primary: "#F0A30A",
  primarySoft: "#3A2C0C",
  primaryFaint: "#221D12",
  link: "#FFC552",
  leaf: "#4A380F",
  primaryDeep: "#1D1F24",
  primaryPressed: "#D99308",
  onPrimary: "#101114",
  onDark: "#FFFFFF",
  paid: "#5CD69A",
  paidSoft: "#10301F",
  paidFill: "#067647",
  dangerFill: "#B42318",
  waiting: "#FF9D5C",
  waitingSoft: "#3D2010",
  danger: "#F97066",
  dangerSoft: "#3B1614",
};
