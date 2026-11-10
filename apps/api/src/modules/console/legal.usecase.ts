import { AppError, type LegalKind, newId } from "@omari/core";

import { isUniqueViolation } from "../../platform/db";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

export interface LegalVersionRow {
  /** Businesses whose application accepted this version. Terms only. */
  acceptances: number;
  id: string;
  /** Whether it is the version in force for its kind. */
  inForce: boolean;
  kind: LegalKind;
  publishedAt: string;
  /** The operator who published it, when one did. */
  publishedBy: null | string;
  version: string;
}

/**
 * Every published version, newest first, with how many businesses accepted
 * each version of the terms (UI-SPEC 4.1 item 58).
 *
 * ponytail: one read of up to 200 versions; a cursor when there are more.
 */
export const listLegal = (
  operator: OperatorContext,
): Promise<LegalVersionRow[]> =>
  withOperatorScope(operator, { permission: "legal.publish" }, async (tx) => {
    const rows = await tx.legalDocument.findMany({
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        kind: true,
        publishedAt: true,
        publishedBy: true,
        version: true,
      },
      take: 200,
    });
    const accepted = await tx.verificationCase.groupBy({
      _count: true,
      by: ["termsVersion"],
      where: { termsVersion: { in: rows.map((row) => row.version) } },
    });
    const publishers = await tx.operator.findMany({
      select: { id: true, name: true },
      where: {
        id: { in: rows.flatMap((row) => row.publishedBy ?? []) },
      },
    });
    const seen = new Set<LegalKind>();
    return rows.map((row) => {
      const inForce = !seen.has(row.kind);
      seen.add(row.kind);
      return {
        acceptances:
          row.kind === "TERMS"
            ? (accepted.find((group) => group.termsVersion === row.version)
                ?._count ?? 0)
            : 0,
        id: row.id,
        inForce,
        kind: row.kind,
        publishedAt: row.publishedAt.toISOString(),
        publishedBy:
          publishers.find(({ id }) => id === row.publishedBy)?.name ?? null,
        version: row.version,
      };
    });
  });

/** The words of one version, in force or not: what those who accepted it read. */
export const readLegal = (
  operator: OperatorContext,
  id: string,
): Promise<{ body: string }> =>
  withOperatorScope(operator, { permission: "legal.publish" }, async (tx) => {
    const row = await tx.legalDocument.findUnique({
      select: { body: true },
      where: { id },
    });
    if (!row) throw new AppError("NOT_FOUND", "no such version");
    return row;
  });

/**
 * Publishes a version, which is in force at once and for good: a version is
 * never edited or withdrawn, only followed by the next one (design 11.4).
 */
export async function publishLegal(
  operator: OperatorContext,
  input: { body: string; kind: LegalKind; version: string },
): Promise<{ id: string }> {
  const id = newId();
  try {
    await withOperatorScope(
      operator,
      { permission: "legal.publish" },
      async (tx) => {
        await tx.legalDocument.create({
          data: { ...input, id, publishedBy: operator.id },
        });
        await auditAs(tx, operator, {
          action: "legal.published",
          after: {
            characters: input.body.length,
            kind: input.kind,
            version: input.version,
          },
          resource: { id, type: "legal_document" },
        });
      },
    );
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "that version is already published");
    throw error;
  }
  return { id };
}
