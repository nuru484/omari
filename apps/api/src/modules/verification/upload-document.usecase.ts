import {
  AppError,
  type DocumentKind,
  newId,
  type OnboardingView,
  stepOfDocument,
} from "@omari/core";
import { createHash } from "node:crypto";

import type { Tx } from "../../platform/db";

import { logger } from "../../platform/logging";
import { scan } from "../../platform/scanner";
import { putPrivate } from "../../platform/storage";
import { assertStepOpen, changeStep, type Session } from "./application";
import {
  accepts,
  EXTENSIONS,
  MAX_UPLOADS_PER_KIND,
  sniff,
} from "./domain/files";

/**
 * Keeps one document of an application (design 6.12). The file's type is
 * read from its bytes, it is scanned, and it is stored under a random name
 * before its row is written, so no transaction holds a file write. The
 * document it replaces keeps its row and its file.
 */
export async function uploadDocument(
  session: Session,
  businessId: string,
  kind: DocumentKind,
  bytes: Buffer,
): Promise<OnboardingView> {
  const step = stepOfDocument(kind);
  // Before anything is stored: the sender owns this application and may change this step.
  // The limit is asked here as well as where the row is written, so an
  // upload past it is refused before it takes any room.
  const refusePastLimit = async (tx: Tx) => {
    const kept = await tx.verificationDocument.count({
      where: { businessId, kind },
    });
    if (kept >= MAX_UPLOADS_PER_KIND)
      throw new AppError("RATE_LIMITED", `too many ${kind} uploads`);
  };
  await assertStepOpen(session, businessId, step, refusePastLimit);

  const type = sniff(bytes);
  if (!type || !accepts(kind, type))
    throw new AppError("FILE_REJECTED", `${kind} cannot be ${type ?? "this"}`);
  if ((await scan(bytes)) === "INFECTED") {
    logger.warn({ businessId, kind }, "upload refused by the scanner");
    throw new AppError("FILE_REJECTED", "scanner flagged the file");
  }

  const id = newId();
  const storageKey = `${businessId}/verification/${id}.${EXTENSIONS[type]}`;
  // ponytail: if the transaction below fails, this file stays with no row.
  // It is unreachable and small; a sweep can follow if it ever matters.
  await putPrivate(storageKey, bytes);

  return changeStep(
    session,
    businessId,
    step,
    "verification.document_uploaded",
    async (tx, actor) => {
      await refusePastLimit(tx);
      await tx.verificationDocument.updateMany({
        data: { replacedAt: new Date() },
        where: { businessId, kind, replacedAt: null },
      });
      const document = {
        contentType: type,
        id,
        kind,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        size: bytes.length,
      };
      await tx.verificationDocument.create({
        data: {
          ...document,
          businessId,
          storageKey,
          uploadedBy: actor.personId,
        },
      });
      return { after: document };
    },
  );
}
