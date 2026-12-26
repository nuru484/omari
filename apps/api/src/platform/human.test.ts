import { describe, expect, it, vi } from "vitest";

import { isHuman } from "./human";

const answering = (body: unknown, ok = true) =>
  vi.fn(() => Promise.resolve({ json: () => Promise.resolve(body), ok }));

describe("isHuman", () => {
  it("asks nothing where no key is set", async () => {
    const fetcher = answering({ success: false });
    expect(await isHuman(undefined, undefined, undefined, fetcher)).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("takes only a token Cloudflare vouches for", async () => {
    expect(
      await isHuman("t", "1.2.3.4", "key", answering({ success: true })),
    ).toBe(true);
    expect(
      await isHuman("t", undefined, "key", answering({ success: false })),
    ).toBe(false);
    const none = answering({ success: true });
    expect(await isHuman(undefined, undefined, "key", none)).toBe(false);
    expect(await isHuman("x".repeat(3000), undefined, "key", none)).toBe(false);
    expect(none).not.toHaveBeenCalled();
  });

  it("goes on under the other limits when Cloudflare is away", async () => {
    const away = vi.fn(() => Promise.reject(new Error("down")));
    expect(await isHuman("t", undefined, "key", away)).toBe(true);
    expect(await isHuman("t", undefined, "key", answering({}, false))).toBe(
      true,
    );
  });
});
