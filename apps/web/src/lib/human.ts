/** The header a token goes in. */
export const humanHeaders = (
  token: string | undefined,
): Record<string, string> => (token ? { "X-Human-Check": token } : {});
