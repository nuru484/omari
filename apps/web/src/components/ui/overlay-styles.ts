// Modal widths. A drawer is 480 or 640; a modal is 480, 640 or 960.
// Anything that needs more room than 960 is a page, not an overlay.
export const overlayWidthClass = {
  sm: "sm:max-w-[30rem]",
  md: "sm:max-w-[40rem]",
  lg: "sm:max-w-[60rem]",
} as const;

export type OverlaySize = keyof typeof overlayWidthClass;
