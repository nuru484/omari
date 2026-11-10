import { type ErrorCode, ERRORS, isErrorCode } from "@omari/core";
import type { SerializedError } from "@reduxjs/toolkit";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";

export interface ShownError {
  code?: ErrorCode;
  message: string;
  requestId?: string;
}

const OFFLINE = "No connection. Check your internet and try again.";

/**
 * What a failed call says to a person: the catalogue's message for the
 * envelope's code, never the server's own text, and the request id to quote.
 */
export function shownError(
  error: FetchBaseQueryError | SerializedError | undefined,
): ShownError {
  if (!error || !("status" in error))
    return { message: ERRORS.INTERNAL.message };
  if (error.status === "FETCH_ERROR") return { message: OFFLINE };
  const body: unknown = "data" in error ? error.data : undefined;
  const { code, requestId } =
    typeof body === "object" && body !== null
      ? (body as { code?: unknown; requestId?: unknown })
      : {};
  return {
    ...(isErrorCode(code)
      ? { code, message: ERRORS[code].message }
      : { message: ERRORS.INTERNAL.message }),
    ...(typeof requestId === "string" ? { requestId } : {}),
  };
}
