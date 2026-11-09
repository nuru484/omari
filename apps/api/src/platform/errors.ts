import type { ErrorRequestHandler, RequestHandler } from "express";

import { AppError, ERRORS } from "@omari/core";
import { z } from "zod";

import { currentContext, logger, reportError } from "./logging";

const isParserError = (
  error: unknown,
): error is { status: number; type: string } =>
  typeof error === "object" &&
  error !== null &&
  "type" in error &&
  "status" in error &&
  typeof error.status === "number" &&
  error.status < 500;

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof z.ZodError)
    return new AppError(
      "VALIDATION_FAILED",
      "request failed validation",
      error.issues.map((issue) => ({
        message: issue.message,
        path: issue.path.join("."),
      })),
    );
  if (isParserError(error))
    return new AppError("VALIDATION_FAILED", error.type);
  return new AppError(
    "INTERNAL",
    error instanceof Error ? error.message : String(error),
  );
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_FOUND", "no such route"));
};

/** The stable envelope { code, message, details?, requestId }: no stack or SQL crosses it. */
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const failure = toAppError(error);
  if (failure.status >= 500) reportError(error);
  else
    logger.info(
      { code: failure.code, reason: failure.message },
      "request refused",
    );
  if (res.headersSent) return;
  res.status(failure.status).json({
    code: failure.code,
    message: ERRORS[failure.code].message,
    ...(failure.details === undefined ? {} : { details: failure.details }),
    requestId: currentContext()?.requestId,
  });
};
