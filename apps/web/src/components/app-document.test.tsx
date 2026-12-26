import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppDocument } from "./app-document";
import { Providers } from "./providers";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
  headers: () => Promise.resolve(request.headers),
}));
vi.mock("@/lib/fonts", () => ({ fontVariables: "fonts" }));

type Element = ReactElement<{ children?: ReactNode; nonce?: string }>;

async function providersOf(): Promise<Element> {
  const html = (await AppDocument({ children: <p>page</p> })) as Element;
  const body = html.props.children as Element;
  const providers = body.props.children;
  if (!isValidElement(providers)) throw new Error("no providers element");
  return providers as Element;
}

describe("AppDocument", () => {
  beforeEach(() => {
    request.headers = new Headers();
  });

  it("hands the request's CSP nonce to the providers", async () => {
    request.headers = new Headers({ "x-nonce": "abc" });
    const providers = await providersOf();
    expect(providers.type).toBe(Providers);
    expect(providers.props.nonce).toBe("abc");
  });

  it("passes no nonce when the proxy set none", async () => {
    expect((await providersOf()).props.nonce).toBeUndefined();
  });
});
