import { look } from "../lib/look";
import { DARK, LIGHT, type Palette } from "./palette";

/** The colours this run of the app is drawn in; they are told in palette.ts. */
export const color: Palette = look === "dark" ? DARK : LIGHT;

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
