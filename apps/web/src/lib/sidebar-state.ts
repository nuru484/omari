// The name of the cookie the sidebar writes when it is toggled, and the
// pure logic for turning its raw value back into the initial open state on
// the server. It lives outside the sidebar primitive, which is a client
// component, so the server layout can import it without browser-only code.

export const SIDEBAR_STATE_COOKIE = "sidebar_state";

// An unknown value opens the sidebar, because open is the state a new
// reader expects and the rail is one click away.
export function sidebarOpenFromCookie(value: string | undefined): boolean {
  return value !== "false";
}

// The sidebar's width, which the reader sets by dragging its edge and which
// the server reads back so the first paint is already at that width.
export const SIDEBAR_WIDTH_COOKIE = "sidebar_width";

// The default is the width the console was designed at. The narrow bound
// sits just under it, so narrowing is a nudge that never squeezes the
// labels; the wide bound still leaves the page its room.
export const SIDEBAR_MIN_WIDTH = 228;
export const SIDEBAR_DEFAULT_WIDTH = 236;
export const SIDEBAR_MAX_WIDTH = 360;

export function clampSidebarWidth(width: number): number {
  return Math.min(
    SIDEBAR_MAX_WIDTH,
    Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)),
  );
}

// A missing or unreadable value opens at the default; a number outside the
// bounds, written by hand or by an older build, is held to the bound.
export function sidebarWidthFromCookie(value: string | undefined): number {
  const width = Number(value);
  return value === undefined || value.trim() === "" || !Number.isFinite(width)
    ? SIDEBAR_DEFAULT_WIDTH
    : clampSidebarWidth(width);
}

// Where the sidebar starts on each sign-in, by the person's preference
// (expanded or folded to its icons); toggled after that, it keeps the
// reader's own choice until the next sign-in.
export function startSidebar(start: "expanded" | "icons"): void {
  if (typeof document === "undefined") return;
  document.cookie = `${SIDEBAR_STATE_COOKIE}=${String(start === "expanded")}; path=/; max-age=${String(60 * 60 * 24 * 365)}; SameSite=Lax`;
}
