import {
  AppError,
  MAX_SUPPLIED_DOCUMENTS,
  newId,
  type SuppliedDocumentView,
} from "@omari/core";
import { createHash } from "node:crypto";

import type { Tx } from "../../platform/db";
import type { BankUserContext } from "./bank-user";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";
import { logger } from "../../platform/logging";
import { scan } from "../../platform/scanner";
import { getPrivate, putPrivate } from "../../platform/storage";
import { EXTENSIONS, sniff } from "../verification";
import { withBankAccess } from "./access";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** The documents a business has up now, newest first: what it and its banks see. */
export async function liveDocuments(
  tx: Tx,
  businessId: string,
): Promise<SuppliedDocumentView[]> {
  const rows = await tx.businessSuppliedDocument.findMany({
    orderBy: { id: "desc" },
    select: {
      contentType: true,
      id: true,
      size: true,
      title: true,
      uploadedAt: true,
    },
    take: MAX_SUPPLIED_DOCUMENTS,
    where: { businessId, removedAt: null },
  });
  return rows.map((row) => ({
    ...row,
    uploadedAt: row.uploadedAt.toISOString(),
  }));
}

export const suppliedDocuments = (
  session: Session,
  businessId: string,
): Promise<SuppliedDocumentView[]> =>
  withActor(session, businessId, "bank.authorise", (tx) =>
    liveDocuments(tx, businessId),
  );

/**
 * The owner puts up a document for the banks the business authorises
 * (design 7.28): a PDF or a photo, read by what its bytes are, scanned, and
 * stored under a random name before its row is written, so no transaction
 * holds a file write. It is the business's own paper and is always shown
 * as that.
 */
export async function supplyDocument(
  session: Session,
  businessId: string,
  title: string,
  bytes: Buffer,
): Promise<SuppliedDocumentView> {
  // Asked here as well as where the row is written, so a document past the
  // limit, or from someone who may not, takes no room.
  const refusePastLimit = async (tx: Tx) => {
    const up = await tx.businessSuppliedDocument.count({
      where: { businessId, removedAt: null },
    });
    if (up >= MAX_SUPPLIED_DOCUMENTS)
      throw new AppError("RATE_LIMITED", "too many supplied documents");
  };
  await withActor(session, businessId, "bank.authorise", (tx, actor) => {
    requireApproved(actor);
    return refusePastLimit(tx);
  });

  const type = sniff(bytes);
  if (!type) throw new AppError("FILE_REJECTED", "not a PDF or a photo");
  if ((await scan(bytes)) === "INFECTED") {
    logger.warn({ businessId }, "supplied document refused by the scanner");
    throw new AppError("FILE_REJECTED", "scanner flagged the file");
  }

  const id = newId();
  const storageKey = `${businessId}/bank-documents/${id}.${EXTENSIONS[type]}`;
  // ponytail: if the transaction below fails, this file stays with no row.
  // It is unreachable and small; a sweep can follow if it ever matters.
  await putPrivate(storageKey, bytes);

  return withActor(session, businessId, "bank.authorise", async (tx, actor) => {
    requireApproved(actor);
    await refusePastLimit(tx);
    const uploadedAt = new Date();
    const document = { contentType: type, id, size: bytes.length, title };
    await tx.businessSuppliedDocument.create({
      data: {
        ...document,
        businessId,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        storageKey,
        uploadedAt,
        uploadedBy: actor.personId,
      },
    });
    await writeAudit(tx, {
      action: "bank_document.supplied",
      actor: { id: actor.personId, type: "PERSON" },
      after: document,
      realm: actor.via,
      resource: { id, type: "business_supplied_document" },
    });
    return { ...document, uploadedAt: uploadedAt.toISOString() };
  });
}

/**
 * The owner takes a document down: banks no longer see it, from now. The
 * file and its row stay, as the record of what was once shown. A suspended
 * business may still do this.
 */
export const removeSuppliedDocument = (
  session: Session,
  businessId: string,
  id: string,
): Promise<void> =>
  withActor(session, businessId, "bank.authorise", async (tx, actor) => {
    const found = await tx.businessSuppliedDocument.findFirst({
      select: { title: true },
      where: { businessId, id },
    });
    if (!found) throw new AppError("NOT_FOUND", "no such document");
    const taken = await tx.businessSuppliedDocument.updateMany({
      data: { removedAt: new Date() },
      where: { businessId, id, removedAt: null },
    });
    if (taken.count === 1)
      await writeAudit(tx, {
        action: "bank_document.taken_down",
        actor: { id: actor.personId, type: "PERSON" },
        before: { title: found.title },
        realm: actor.via,
        resource: { id, type: "business_supplied_document" },
      });
  });

/**
 * A bank's person opens a document the business supplied. Like every read
 * it goes through the authorisation and is written down; one that was
 * taken down is no longer there.
 */
export async function documentForBank(
  bankUser: BankUserContext,
  businessId: string,
  documentId: string,
): Promise<{ bytes: Buffer; contentType: string }> {
  const document = await withBankAccess(
    bankUser,
    businessId,
    { kind: "VIEW", what: "document" },
    async (tx) => {
      const found = await tx.businessSuppliedDocument.findFirst({
        select: { contentType: true, storageKey: true },
        where: { businessId, id: documentId, removedAt: null },
      });
      if (!found) throw new AppError("NOT_FOUND", "no such document");
      return found;
    },
  );
  return {
    bytes: await getPrivate(document.storageKey),
    contentType: document.contentType,
  };
}
