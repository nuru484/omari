import { BRAND_GOLD, LOGO } from "@omari/core";

/*
 * The logo. Its dark half takes the colour of the words around it: black on
 * a light ground, white on a dark one. Size it by its height.
 */

/** The O alone, where there is no room for the name or the name is beside it. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox={LOGO.iconBox}
      fillRule="evenodd"
      className={className}
    >
      <path fill={BRAND_GOLD} d={LOGO.gold} />
      <path fill="currentColor" d={LOGO.arc} />
    </svg>
  );
}

/** The whole name. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Omari"
      viewBox={LOGO.nameBox}
      fillRule="evenodd"
      className={className}
    >
      <path fill={BRAND_GOLD} d={LOGO.gold} />
      <path fill="currentColor" d={LOGO.arc + LOGO.word} />
    </svg>
  );
}
