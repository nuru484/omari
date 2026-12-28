import {
  AppError,
  isErrorCode,
  newId,
  type StatementFile,
  type StatementFileFormat,
  statementNumber,
  zId,
} from "@omari/core";
import { statementPdf } from "@omari/paper";
import type { Readable } from "node:stream";
import { z } from "zod";

import type { StatementFile as FileRow } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import {
  AUDIENCES,
  signAccessToken,
  verifyAccessToken,
} from "../../platform/auth";
import { withActor } from "../../platform/authz";
import {
  appDb,
  isUniqueViolation,
  opsDb,
  type Tx,
  withTenant,
} from "../../platform/db";
import { queue } from "../../platform/jobs";
import { reportError } from "../../platform/logging";
import { claim } from "../../platform/rate-limit";
import {
  dropPrivate,
  getPublic,
  openPrivate,
  putPrivate,
  putPrivateStream,
} from "../../platform/storage";
import {
  drawnFrom,
  findStatement,
  statementExcel,
  unchanged,
  VIEW,
} from "./statement.usecase";

/*
 * The PDF and the Excel file of a statement. A year of a busy shop is
 * millions of lines, which no request can wait for, so the worker makes the
 * file and keeps it: asking puts it in a queue and answers at once, and the
 * page asks how it is getting on. It is made only while the records still
 * come to the statement's own figures.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Long enough to press Download, and no longer. */
const LINK_SECONDS = 10 * 60;
/** Reading and writing millions of lines. */
const MAKING_MS = 20 * 60_000;
/** One that has not come by then is not coming: its worker is gone. */
const GIVEN_UP_MS = 45 * 60_000;
const KEPT_MS = 24 * 3_600_000;

const keyOf = (file: { businessId: string; format: string; id: string }) =>
  `statements/${file.businessId}/${file.id}.${file.format.toLowerCase()}`;

async function toView(file: FileRow, personId: string): Promise<StatementFile> {
  const token =
    file.status === "READY"
      ? await signAccessToken(
          AUDIENCES.STATEMENT,
          {
            sessionId: JSON.stringify({
              businessId: file.businessId,
              id: file.id,
            }),
            subject: personId,
          },
          LINK_SECONDS,
        )
      : null;
  return {
    error: file.error !== null && isErrorCode(file.error) ? file.error : null,
    format: file.format as StatementFileFormat,
    id: file.id,
    path: token && `/statement-files/${token}`,
    status: file.status as StatementFile["status"],
  };
}

const failed = (
  tx: Tx,
  file: { businessId: string; id: string },
  why: string,
) =>
  tx.statementFile.updateMany({
    data: { error: why, finishedAt: new Date(), status: "FAILED" },
    where: { businessId: file.businessId, id: file.id, status: "QUEUED" },
  });

/**
 * Asks for a statement's file. One already made, or being made, answers for
 * everyone who asks; otherwise the worker is given a new one to make.
 */
export async function askStatementFile(
  session: Session,
  businessId: string,
  statementId: string,
  format: StatementFileFormat,
): Promise<StatementFile> {
  const ask = () =>
    withActor(session, businessId, VIEW, async (tx, actor) => {
      const statement = await findStatement(tx, actor, statementId);
      if (!(await claim(`statement-file:${businessId}`, 40, 600)))
        throw new AppError("RATE_LIMITED", "statement files of one business");
      await writeAudit(tx, {
        action: "report.exported",
        actor: { id: actor.personId, type: "PERSON" },
        after: { format, number: statement.number, report: "statement" },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
      });
      const now = Date.now();
      const held = await tx.statementFile.findFirst({
        where: { businessId, format, statementId, status: { not: "FAILED" } },
      });
      if (held && now - held.createdAt.getTime() < GIVEN_UP_MS)
        return { file: held, made: false };
      if (held?.status === "READY") return { file: held, made: false };
      if (held) await failed(tx, held, "INTERNAL");
      const file = await tx.statementFile.create({
        data: { businessId, format, id: newId(), statementId },
      });
      return { file, made: true };
    });
  // Asked for twice at once: the second finds what the first began.
  const { file, made } = await ask().catch((error: unknown) => {
    if (isUniqueViolation(error)) return ask();
    throw error;
  });
  if (made)
    await queue("files")
      .add("statement-file", { businessId, id: file.id }, { jobId: file.id })
      .catch(async (error: unknown) => {
        await withTenant(businessId, (tx) => failed(tx, file, "INTERNAL"));
        throw error;
      });
  return toView(file, session.personId);
}

/** How a file is getting on, and where it is once it is ready. */
export const readStatementFile = (
  session: Session,
  businessId: string,
  statementId: string,
  id: string,
): Promise<StatementFile> =>
  withActor(session, businessId, VIEW, async (tx, actor) => {
    await findStatement(tx, actor, statementId);
    const file = await tx.statementFile.findFirst({
      where: { businessId, id, statementId },
    });
    if (!file) throw new AppError("NOT_FOUND", "unknown statement file");
    return toView(file, session.personId);
  });

/** What a job carries. */
export const zStatementFileJob = z.object({ businessId: zId, id: zId });

/**
 * Makes one file, in the worker. A statement whose records have changed is
 * a final answer; anything else that goes wrong is thrown, to be tried again.
 */
export async function makeStatementFile(
  job: z.output<typeof zStatementFileJob>,
): Promise<{ size: number } | null> {
  const { businessId, id } = job;
  const file = await withTenant(businessId, (tx) =>
    tx.statementFile.findFirst({
      include: { statement: true },
      where: { businessId, id, status: "QUEUED" },
    }),
  );
  if (!file) return null;
  const key = keyOf(file);
  try {
    const made = await withTenant(
      businessId,
      async (tx) => {
        // The role's own 30 seconds a query is for people waiting.
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(MAKING_MS)}, true)`;
        await unchanged(tx, file.statement);
        return file.format === "PDF"
          ? { pdf: await drawnFrom(tx, file.statement) }
          : { zip: await statementExcel(tx, file.statement) };
      },
      appDb,
      MAKING_MS,
    );
    // A try that died part way may have left some of it.
    await dropPrivate(key);
    let size: number;
    if (made.pdf) {
      const { logoKey, ...drawn } = made.pdf;
      const logo = logoKey && (await getPublic(logoKey));
      const bytes = Buffer.from(
        await statementPdf(drawn, logo ? new Uint8Array(logo) : undefined),
      );
      await putPrivate(key, bytes);
      size = bytes.length;
    } else {
      await putPrivateStream(key, made.zip.body);
      size = made.zip.length;
    }
    await withTenant(businessId, (tx) =>
      tx.statementFile.updateMany({
        data: { finishedAt: new Date(), size, status: "READY" },
        where: { businessId, id, status: "QUEUED" },
      }),
    );
    return { size };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    await withTenant(businessId, (tx) => failed(tx, file, error.code));
    return null;
  }
}

/** Says a file will not come, once the last try at it has failed. */
export const giveUpStatementFile = (
  job: z.output<typeof zStatementFileJob>,
): Promise<unknown> =>
  withTenant(job.businessId, (tx) => failed(tx, job, "INTERNAL"));

const zLink = z.strictObject({ businessId: zId, id: zId });

/** The file behind a link, for the ten minutes it works. */
export async function openStatementFile(token: string): Promise<{
  body: Readable;
  format: StatementFileFormat;
  name: string;
  size: number;
}> {
  const claims = await verifyAccessToken(AUDIENCES.STATEMENT, token);
  if (!claims) throw new AppError("NOT_FOUND", "the link has ended");
  const { businessId, id } = zLink.parse(JSON.parse(claims.sessionId));
  const file = await withActor(
    { personId: claims.subject, via: "APP" },
    businessId,
    VIEW,
    async (tx, actor) => {
      const found = await tx.statementFile.findFirst({
        where: { businessId, id, status: "READY" },
      });
      if (!found) throw new AppError("NOT_FOUND", "the file is gone");
      const { number } = await findStatement(tx, actor, found.statementId);
      return { ...found, number };
    },
  );
  const format = file.format as StatementFileFormat;
  return {
    body: await openPrivate(keyOf(file)),
    format,
    name: `statement-${statementNumber(file.number)}.${format.toLowerCase()}`,
    size: Number(file.size),
  };
}

/** Drops files a day after they were made; asked for again, one is made again. */
export async function sweepStatementFiles(): Promise<number> {
  const old = await opsDb.statementFile.findMany({
    select: { businessId: true, format: true, id: true },
    take: 500,
    where: { createdAt: { lt: new Date(Date.now() - KEPT_MS) } },
  });
  for (const file of old) {
    try {
      await dropPrivate(keyOf(file));
      await opsDb.statementFile.delete({
        where: {
          businessId_id: { businessId: file.businessId, id: file.id },
        },
      });
    } catch (error) {
      reportError(error, { file: file.id }, "statement file not dropped");
    }
  }
  return old.length;
}
