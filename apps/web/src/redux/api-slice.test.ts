// @vitest-environment node
import { describe, expect, it } from "vitest";

import { apiSlice, csrfTokenIn, withCsrf } from "./api-slice";
import { authApi } from "./auth-api";
import { makeStore } from "./store";

const session = {
  csrfToken: "c".repeat(64),
  person: { id: "p1", phone: "+233241234567" },
};

describe("the CSRF token on API calls", () => {
  it("is absent until someone is signed in", () => {
    const store = makeStore();

    expect(csrfTokenIn(store.getState())).toBeUndefined();
    expect(withCsrf(new Headers(), store).has("X-CSRF-Token")).toBe(false);
  });

  it("is read from the signed-in session and sent as X-CSRF-Token", async () => {
    const store = makeStore();
    await store.dispatch(
      authApi.util.upsertQueryData("me", undefined, session),
    );

    expect(csrfTokenIn(store.getState())).toBe(session.csrfToken);
    expect(withCsrf(new Headers(), store).get("X-CSRF-Token")).toBe(
      session.csrfToken,
    );
  });

  it("is gone once the cache is reset at sign-out", async () => {
    const store = makeStore();
    await store.dispatch(
      authApi.util.upsertQueryData("me", undefined, session),
    );

    store.dispatch(apiSlice.util.resetApiState());

    expect(csrfTokenIn(store.getState())).toBeUndefined();
  });
});
