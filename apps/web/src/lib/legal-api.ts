import type { LegalDocumentView, LegalKind } from "@omari/core";

const API = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(
  /\/+$/,
  "",
);

/** The version of a legal text in force, or null when none is published yet. */
export async function readLegal(
  kind: LegalKind,
): Promise<LegalDocumentView | null> {
  const response = await fetch(`${API}/v1/legal/${kind.toLowerCase()}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`legal text failed: ${String(response.status)}`);
  return (await response.json()) as LegalDocumentView;
}
