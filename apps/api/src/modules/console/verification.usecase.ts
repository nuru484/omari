import {
  AppError,
  type BusinessCategory,
  type BusinessRegistration,
  type BusinessStatus,
  type DocumentKind,
  type GeoPoint,
  maskGhanaCard,
  newId,
  type OnboardingStep,
  type PayerNetwork,
  reviewChecks,
  type VerificationCheckKind,
} from "@omari/core";

import { openField } from "../../platform/field-crypto";
import { getPrivate } from "../../platform/storage";
import { pointOf } from "../businesses";
import { confirmOwnershipTransfer } from "../staff";
import {
  approveApplication,
  rejectApplication,
  requestMoreInformation,
  startReview,
} from "../verification";
import {
  allow,
  auditAs,
  type OperatorContext,
  withOperatorScope,
} from "./operator";

export interface QueueRow {
  businessId: string;
  category: BusinessCategory;
  name: string;
  registration: BusinessRegistration;
  status: BusinessStatus;
  /** How many times it has been sent: more than one means it came back. */
  submissions: number;
  /** When it was last sent: the queue's age counts from here. */
  submittedAt: string;
}

/**
 * The applications waiting for a decision, oldest first, 50 at a time
 * (UI-SPEC 4.1 item 45). `after` is the last row of the page before.
 */
export const verificationQueue = (
  operator: OperatorContext,
  after?: { businessId: string; submittedAt: string },
): Promise<{ next: QueueRow | null; queue: QueueRow[] }> =>
  withOperatorScope(
    operator,
    { permission: "verification.review" },
    async (tx) => {
      const rows = await tx.verificationCase.findMany({
        orderBy: [{ submittedAt: "asc" }, { businessId: "asc" }],
        select: {
          business: {
            select: {
              category: true,
              id: true,
              name: true,
              registration: true,
              status: true,
            },
          },
          submissions: true,
          submittedAt: true,
        },
        take: 51,
        where: {
          business: { status: { in: ["SUBMITTED", "IN_REVIEW"] } },
          submittedAt: { not: null },
          ...(after
            ? {
                OR: [
                  { submittedAt: { gt: new Date(after.submittedAt) } },
                  {
                    businessId: { gt: after.businessId },
                    submittedAt: new Date(after.submittedAt),
                  },
                ],
              }
            : {}),
        },
      });
      const queue = rows.slice(0, 50).map((row) => ({
        businessId: row.business.id,
        category: row.business.category,
        name: row.business.name,
        registration: row.business.registration,
        status: row.business.status,
        submissions: row.submissions,
        submittedAt: (row.submittedAt ?? new Date(0)).toISOString(),
      }));
      return { next: rows.length > 50 ? (queue.at(-1) ?? null) : null, queue };
    },
  );

export interface CaseView {
  branch: {
    digitalAddress: null | string;
    location: null | string;
    name: string;
    point: GeoPoint | null;
  } | null;
  business: {
    category: BusinessCategory;
    id: string;
    merchantCode: string;
    name: string;
    registration: BusinessRegistration;
    status: BusinessStatus;
    tin: null | string;
  };
  checks: {
    at: string;
    /** The operator who recorded it; null when the system did. */
    by: null | string;
    detail: null | string;
    kind: string;
    passed: boolean;
  }[];
  /** Every file ever sent, newest first; `current` marks the ones on file now. */
  documents: {
    contentType: string;
    current: boolean;
    id: string;
    kind: DocumentKind;
    size: number;
    uploadedAt: string;
  }[];
  /** Masked. The full number is a separate, audited read. */
  ghanaCard: null | string;
  /** As the owner gave it, to hold against the card and the wallet. */
  ownerName: null | string;
  ownerPhone: null | string;
  reopenedSteps: string[];
  reviewNote: null | string;
  submissions: number;
  submittedAt: null | string;
  wallet: {
    confirmed: boolean;
    msisdn: string;
    network: PayerNetwork;
  } | null;
}

/**
 * One application as its reviewer sees it (UI-SPEC 4.1 item 46): details,
 * every document ever sent, the checks so far. Opening it is audited.
 */
export const openCase = (
  operator: OperatorContext,
  businessId: string,
): Promise<CaseView> =>
  withOperatorScope(
    operator,
    {
      businessId,
      permission: "verification.review",
      read: {
        action: "verification.case_viewed",
        resource: { id: businessId, type: "business" },
      },
    },
    async (tx) => {
      const business = await tx.business.findUnique({
        select: {
          branches: {
            orderBy: { id: "asc" },
            select: {
              digitalAddress: true,
              latitude: true,
              location: true,
              longitude: true,
              name: true,
            },
            take: 1,
          },
          category: true,
          id: true,
          memberships: {
            select: { name: true, person: { select: { phone: true } } },
            where: { role: "OWNER" },
          },
          merchantCode: true,
          name: true,
          registration: true,
          status: true,
          tin: true,
          verificationCase: {
            include: {
              checks: { orderBy: { checkedAt: "asc" }, take: 200 },
              documents: { orderBy: { uploadedAt: "desc" }, take: 200 },
            },
          },
        },
        where: { id: businessId },
      });
      const record = business?.verificationCase;
      if (!business || !record) throw new AppError("NOT_FOUND", "no such case");
      return {
        branch: business.branches[0]
          ? {
              digitalAddress: business.branches[0].digitalAddress,
              location: business.branches[0].location,
              name: business.branches[0].name,
              point: pointOf(business.branches[0]),
            }
          : null,
        business: {
          category: business.category,
          id: business.id,
          merchantCode: business.merchantCode,
          name: business.name,
          registration: business.registration,
          status: business.status,
          tin: business.tin,
        },
        checks: record.checks.map((check) => ({
          at: check.checkedAt.toISOString(),
          by: check.checkedBy,
          detail: check.detail,
          kind: check.kind,
          passed: check.passed,
        })),
        documents: record.documents.map((document) => ({
          contentType: document.contentType,
          current: document.replacedAt === null,
          id: document.id,
          kind: document.kind,
          size: document.size,
          uploadedAt: document.uploadedAt.toISOString(),
        })),
        ghanaCard: record.ghanaCardEnc
          ? maskGhanaCard(openField(record.ghanaCardEnc, businessId))
          : null,
        ownerName: business.memberships[0]?.name ?? null,
        ownerPhone: business.memberships[0]?.person.phone ?? null,
        reopenedSteps: record.reopenedSteps,
        reviewNote: record.reviewNote,
        submissions: record.submissions,
        submittedAt: record.submittedAt?.toISOString() ?? null,
        wallet:
          record.walletMsisdn && record.walletNetwork
            ? {
                confirmed: record.walletVerifiedAt !== null,
                msisdn: record.walletMsisdn,
                network: record.walletNetwork,
              }
            : null,
      };
    },
  );

/** The owner's whole Ghana Card number, to compare with the card's photo. Each view is audited. */
export const revealGhanaCard = (
  operator: OperatorContext,
  businessId: string,
): Promise<{ number: string }> =>
  withOperatorScope(
    operator,
    {
      businessId,
      permission: "verification.review",
      read: {
        action: "verification.ghana_card_viewed",
        resource: { id: businessId, type: "business" },
      },
    },
    async (tx) => {
      const record = await tx.verificationCase.findUnique({
        select: { ghanaCardEnc: true },
        where: { businessId },
      });
      if (!record?.ghanaCardEnc)
        throw new AppError("NOT_FOUND", "no card number on file");
      return { number: openField(record.ghanaCardEnc, businessId) };
    },
  );

/**
 * One document's bytes, for the viewer. The audit entry is committed
 * before the file is read: a view is never served unrecorded (design 6.12).
 */
export async function readDocument(
  operator: OperatorContext,
  businessId: string,
  documentId: string,
): Promise<{ bytes: Buffer; contentType: string }> {
  const document = await withOperatorScope(
    operator,
    {
      businessId,
      permission: "verification.review",
      read: {
        action: "verification.document_viewed",
        resource: { id: documentId, type: "verification_document" },
      },
    },
    async (tx) => {
      const found = await tx.verificationDocument.findUnique({
        select: { contentType: true, storageKey: true },
        where: { businessId_id: { businessId, id: documentId } },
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

/** Records one line of the reviewer's checklist. Checks are kept, never edited. */
export const recordCheck = (
  operator: OperatorContext,
  businessId: string,
  check: {
    detail?: string | undefined;
    kind: VerificationCheckKind;
    passed: boolean;
  },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "verification.review" },
    async (tx) => {
      const exists = await tx.verificationCase.count({ where: { businessId } });
      if (exists === 0) throw new AppError("NOT_FOUND", "no such case");
      const id = newId();
      await tx.verificationCheck.create({
        data: {
          businessId,
          checkedBy: operator.id,
          detail: check.detail?.trim() ? check.detail.trim() : null,
          id,
          kind: check.kind,
          passed: check.passed,
        },
      });
      await auditAs(tx, operator, {
        action: "verification.check_recorded",
        after: { kind: check.kind, passed: check.passed },
        resource: { id, type: "verification_check" },
      });
    },
  );

/*
 * The decisions. Each checks the reviewer's permission here, then runs the
 * verification module's use case in the operator's name, which owns the
 * status move, its event and its audit entry.
 */

const reviewer = (operator: OperatorContext) => {
  allow(operator, "verification.review");
  return { operatorId: operator.id };
};

/** Picks an application up. Opening a case that was only submitted does this. */
export const beginReview = (
  operator: OperatorContext,
  businessId: string,
): Promise<void> => startReview(reviewer(operator), businessId);

/** Approves once every check the application needs has passed (design 7.2). */
export async function approve(
  operator: OperatorContext,
  businessId: string,
): Promise<void> {
  const by = reviewer(operator);
  await withOperatorScope(
    operator,
    { businessId, permission: "verification.review" },
    async (tx) => {
      const found = await tx.business.findUnique({
        select: {
          registration: true,
          status: true,
          verificationCase: {
            select: {
              checks: { select: { checkedAt: true, kind: true, passed: true } },
              documents: {
                select: { kind: true, uploadedAt: true },
                where: { replacedAt: null },
              },
            },
          },
        },
        where: { id: businessId },
      });
      // Anything not in review is refused by the decision itself.
      if (found?.status !== "IN_REVIEW") return;
      const waiting = reviewChecks({
        checks: (found.verificationCase?.checks ?? []).map((check) => ({
          at: check.checkedAt.toISOString(),
          kind: check.kind,
          passed: check.passed,
        })),
        documents: (found.verificationCase?.documents ?? []).map(
          (document) => ({
            current: true,
            kind: document.kind,
            uploadedAt: document.uploadedAt.toISOString(),
          }),
        ),
        registration: found.registration,
      }).filter(({ standing }) => standing !== "PASSED");
      if (waiting.length > 0)
        throw new AppError(
          "APPLICATION_NOT_CHECKED",
          waiting.map(({ kind }) => kind).join(", "),
        );
    },
  );
  await approveApplication(by, businessId);
}

export const askForMore = (
  operator: OperatorContext,
  businessId: string,
  ask: { message: string; steps: readonly OnboardingStep[] },
): Promise<void> => requestMoreInformation(reviewer(operator), businessId, ask);

export const reject = (
  operator: OperatorContext,
  businessId: string,
  reason: string,
): Promise<void> => rejectApplication(reviewer(operator), businessId, reason);

/** Confirms the open request to change a business's owner (design 7.3). */
export const confirmTransfer = (
  operator: OperatorContext,
  businessId: string,
): Promise<void> => confirmOwnershipTransfer(reviewer(operator), businessId);
