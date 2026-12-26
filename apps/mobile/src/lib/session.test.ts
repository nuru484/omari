import { expect, it } from "vitest";

import { ApiError } from "./api";
import { createSession } from "./session";

const session = (who: string, expiresAt = "2000-01-01T00:00:00.000Z") => ({
  accessToken: `access-${who}`,
  expiresAt,
  person: { id: who, name: who, phone: "+233240000000" },
  refreshToken: `refresh-${who}`,
});
const LATER = "2999-01-01T00:00:00.000Z";

/** A phone whose refresh is answered only when the test says so. */
function phone(stored: string | null) {
  const vault = { held: stored };
  let answer: { no: (error: unknown) => void; yes: (body: unknown) => void };
  const made = createSession({
    api: {
      request: (_method, path) =>
        path === "/auth/refresh"
          ? new Promise((yes, no) => {
              answer = { no, yes };
            })
          : Promise.resolve(
              path === "/auth/sign-in"
                ? { step: "DONE", ...session("kofi", LATER) }
                : {},
            ),
    },
    installationId: () => Promise.resolve("phone"),
    vault: {
      get: () => Promise.resolve(vault.held),
      set: (value) => {
        vault.held = value;
        return Promise.resolve();
      },
    },
  });
  return {
    refuse: () => {
      answer.no(new ApiError(401, "UNAUTHENTICATED", "Ended"));
    },
    renew: () => {
      answer.yes(session("ama", LATER));
    },
    session: made,
    vault,
  };
}
const signIn = { password: "x", phone: "+233240000001" };

it("forgets a sign-in the server has ended", async () => {
  const at = phone(JSON.stringify(session("ama")));
  await at.session.load();
  const call = at.session.request("GET", "/me");
  await Promise.resolve();
  at.refuse();
  await expect(call).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  expect(at.vault.held).toBeNull();
  expect(at.session.person()).toBeNull();
});

it("keeps whoever signed in while the last person's refresh was away, however it ends", async () => {
  for (const end of ["refuse", "renew"] as const) {
    const at = phone(JSON.stringify(session("ama")));
    await at.session.load();
    const call = at.session.request("GET", "/me");
    await Promise.resolve();
    await at.session.signOut();
    await at.session.signIn(signIn);
    at[end]();
    await expect(call).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(at.session.person()?.id).toBe("kofi");
    expect(at.vault.held).toContain("refresh-kofi");
  }
});

it("leaves the stored sign-in alone when it is no longer the one refused", async () => {
  const at = phone(JSON.stringify(session("ama")));
  await at.session.load();
  const call = at.session.request("GET", "/me");
  await Promise.resolve();
  at.vault.held = JSON.stringify(session("kofi", LATER));
  at.refuse();
  await expect(call).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  expect(at.vault.held).toContain("refresh-kofi");
});
