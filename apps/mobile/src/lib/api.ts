import { type ErrorCode, ERRORS, isErrorCode } from "@omari/core";

/**
 * A refused or failed call. `code` is what callers branch on and `message`
 * is the catalogue's plain sentence, never the server's own text. OFFLINE
 * covers no network, a timeout and a build with no server address: to the
 * person at the counter they are the same thing.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "OFFLINE",
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type Method = "GET" | "POST" | "PUT";

export interface Api {
  /** `body` is sent as JSON, or as the file itself when it is a Blob. */
  request(
    method: Method,
    path: string,
    body?: unknown,
    /** A bearer token for this call, in place of the client's own. */
    token?: string,
  ): Promise<unknown>;
}

/**
 * A read that has had no answer after this share of its time is asked once
 * more: on a weak network the first is usually lost, not slow. Only a read,
 * which changes nothing by being asked twice.
 */
const FIRST_TRY = 0.4;

const OFFLINE = "No internet. Cash and credit sales still work.";

export function createApi(options: {
  appVersion: string;
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** The device's bearer token, once the phone has one. */
  token?: string;
}): Api {
  const send = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");
  return {
    async request(method, path, body, token = options.token) {
      if (!base) throw new ApiError(0, "OFFLINE", OFFLINE);
      const file = typeof Blob !== "undefined" && body instanceof Blob;
      const whole = options.timeoutMs ?? 20_000;
      const ask = async (ms: number) => {
        const controller = new AbortController();
        const timer = setTimeout(() => {
          controller.abort();
        }, ms);
        try {
          const response = await send(`${base}/v1${path}`, {
            method,
            signal: controller.signal,
            headers: {
              "X-App-Version": options.appVersion,
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              ...(body === undefined
                ? {}
                : {
                    "Content-Type": file
                      ? body.type || "application/octet-stream"
                      : "application/json",
                  }),
            },
            ...(body === undefined
              ? {}
              : { body: file ? body : JSON.stringify(body) }),
          });
          return { response, text: await response.text() };
        } catch {
          return { late: controller.signal.aborted };
        } finally {
          clearTimeout(timer);
        }
      };
      let answer = await ask(method === "GET" ? whole * FIRST_TRY : whole);
      if (method === "GET" && "late" in answer && answer.late)
        answer = await ask(whole * (1 - FIRST_TRY));
      if ("late" in answer) throw new ApiError(0, "OFFLINE", OFFLINE);
      const { response, text } = answer;
      const parsed = parse(text);
      if (response.ok) return parsed;
      const { code, requestId } = (parsed ?? {}) as {
        code?: unknown;
        requestId?: unknown;
      };
      const known = isErrorCode(code) ? code : "INTERNAL";
      throw new ApiError(
        response.status,
        known,
        ERRORS[known].message,
        typeof requestId === "string" ? requestId : undefined,
      );
    },
  };
}

function parse(text: string): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}
