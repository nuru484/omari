import type { LegalDocumentView, LegalKind } from "@omari/core";

import { appDb, type Tx } from "../../platform/db";

// Ids are made in time order, so they settle two versions published together.
const NEWEST = [{ publishedAt: "desc" }, { id: "desc" }] as const;

/** The version of a text in force: the one published last. */
export async function currentLegal(
  kind: LegalKind,
): Promise<LegalDocumentView | null> {
  const row = await appDb.legalDocument.findFirst({
    orderBy: [...NEWEST],
    where: { kind },
  });
  return (
    row && {
      body: row.body,
      kind: row.kind,
      publishedAt: row.publishedAt.toISOString(),
      version: row.version,
    }
  );
}

/** The version of the merchant terms an application must accept now. */
export const termsInForce = async (tx: Tx): Promise<string | undefined> =>
  (
    await tx.legalDocument.findFirst({
      orderBy: [...NEWEST],
      select: { version: true },
      where: { kind: "TERMS" },
    })
  )?.version;
