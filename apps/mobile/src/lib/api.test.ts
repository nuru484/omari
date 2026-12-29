import { ERRORS } from "@omari/core";
import { describe, expect, it, vi } from "vitest";

import { ApiError, createApi } from "./api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

function apiWith(
  answer: (url: string, init: RequestInit) => Promise<Response>,
) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) =>
    answer(input as string, init ?? {}),
  );
  const api = createApi({
    appVersion: "1.2.3",
    baseUrl: "http://api.test/",
    fetch,
    timeoutMs: 20,
  });
  return { api, fetch };
}

describe("the phone's API client", () => {
  it("calls /v1 with the app version and returns the body", async () => {
    const { api, fetch } = apiWith(() =>
      Promise.resolve(json(200, { ok: true })),
    );
    expect(await api.request("GET", "/app-config")).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("http://api.test/v1/app-config");
    expect(new Headers(init?.headers).get("x-app-version")).toBe("1.2.3");
  });

  it("carries the device token when the phone has one", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(json(200, {})),
    );
    const api = createApi({
      appVersion: "1.0.0",
      baseUrl: "http://api.test",
      fetch,
      token: "tok_123",
    });
    await api.request("GET", "/sync/pull");
    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer tok_123");
  });

  it("sends a body as JSON", async () => {
    const { api, fetch } = apiWith(() => Promise.resolve(json(200, {})));
    await api.request("POST", "/things", { a: 1 });
    const init = fetch.mock.calls[0]?.[1];
    expect(init?.body).toBe('{"a":1}');
    expect(new Headers(init?.headers).get("content-type")).toBe(
      "application/json",
    );
  });

  it("turns the error envelope into the catalogue's message, never the server's", async () => {
    const { api } = apiWith(() =>
      Promise.resolve(
        json(410, { code: "SALE_EXPIRED", message: "raw", requestId: "r-1" }),
      ),
    );
    const error = await api.request("GET", "/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "SALE_EXPIRED",
      message: ERRORS.SALE_EXPIRED.message,
      requestId: "r-1",
      status: 410,
    });
  });

  it("treats an unknown code or a body that is not JSON as an internal error", async () => {
    for (const response of [
      json(500, { code: "WHO_KNOWS", message: "stack trace" }),
      new Response("<html>502</html>", { status: 502 }),
    ]) {
      const { api } = apiWith(() => Promise.resolve(response));
      const error = await api.request("GET", "/x").catch((e: unknown) => e);
      expect(error).toMatchObject({
        code: "INTERNAL",
        message: ERRORS.INTERNAL.message,
      });
    }
  });

  it("says OFFLINE when the network fails or the API takes too long", async () => {
    const down = apiWith(() => Promise.reject(new TypeError("Network failed")));
    await expect(down.api.request("GET", "/x")).rejects.toMatchObject({
      code: "OFFLINE",
      status: 0,
    });
    const slow = apiWith(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );
    await expect(slow.api.request("GET", "/x")).rejects.toMatchObject({
      code: "OFFLINE",
    });
  });

  it("says OFFLINE when the build has no server address", async () => {
    const api = createApi({ appVersion: "1.0.0", baseUrl: "", fetch: vi.fn() });
    await expect(api.request("GET", "/x")).rejects.toMatchObject({
      code: "OFFLINE",
    });
  });

  it("asks a read with no answer once more, and never a change", async () => {
    const lost = (init: RequestInit) =>
      new Promise<Response>((_, fail) => {
        init.signal?.addEventListener("abort", () => {
          fail(new Error("aborted"));
        });
      });
    let asked = 0;
    const { api, fetch } = apiWith((_url, init) =>
      ++asked === 1 ? lost(init) : Promise.resolve(json(200, { ok: true })),
    );
    expect(await api.request("GET", "/x")).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);

    const dead = apiWith((_url, init) => lost(init));
    await expect(dead.api.request("POST", "/x", {})).rejects.toMatchObject({
      code: "OFFLINE",
    });
    expect(dead.fetch).toHaveBeenCalledTimes(1);
    // With no network at all the answer is at once, and is taken.
    const none = apiWith(() => Promise.reject(new Error("no network")));
    await expect(none.api.request("GET", "/x")).rejects.toMatchObject({
      code: "OFFLINE",
    });
    expect(none.fetch).toHaveBeenCalledTimes(1);
  });
});
