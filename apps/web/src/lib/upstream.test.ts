import { afterEach, describe, expect, it, vi } from "vitest";

import { vouch } from "./upstream";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("vouch", () => {
  it("names the address the proxy added, not one the caller sent", () => {
    vi.stubEnv("WEB_PROXY_KEY", "a-key");
    expect(
      vouch(new Headers({ "x-forwarded-for": "10.0.0.1, 154.160.1.9" })),
    ).toEqual({
      "x-omari-client": "154.160.1.9",
      "x-omari-proxy-key": "a-key",
    });
  });

  it("sends nothing without a key or without an address", () => {
    expect(vouch(new Headers({ "x-forwarded-for": "154.160.1.9" }))).toEqual(
      {},
    );
    vi.stubEnv("WEB_PROXY_KEY", "a-key");
    expect(vouch(new Headers())).toEqual({});
  });
});
