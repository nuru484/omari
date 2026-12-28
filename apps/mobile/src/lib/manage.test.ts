import type { CurrentDevice } from "@omari/core";
import { describe, expect, it } from "vitest";

import { createManage, setupStep } from "./manage";

const device = (change: Partial<CurrentDevice> = {}): CurrentDevice => ({
  branchId: "br1",
  businessId: "b1",
  code: "K7",
  id: "d1",
  name: "Till",
  status: "ACTIVE",
  ...change,
});
const member = { businessId: "b1", hasPin: true };

describe("setupStep", () => {
  it("asks first for a PIN to lock the phone with", () => {
    expect(setupStep({ ...member, hasPin: false }, device())).toBe("PIN");
  });

  it("asks for the phone's branch when it is not at one of this business", () => {
    expect(setupStep(member, null)).toBe("PHONE");
    // Registered, but for another business of the same person.
    expect(setupStep(member, device({ businessId: "b2" }))).toBe("PHONE");
  });

  it("is ready once the phone is active, and not while an older one still waits", () => {
    expect(setupStep(member, device({ status: "PENDING" }))).toBe("PHONE");
    expect(setupStep(member, device())).toBe("READY");
  });
});

describe("a statement's file", () => {
  /** An API whose answers come one after another. */
  const answering = (...answers: object[]) => {
    const asked: string[] = [];
    const manage = createManage({
      request: (method, path) => {
        asked.push(`${method} ${path}`);
        return Promise.resolve(answers.shift());
      },
    });
    const take = () =>
      manage.statementFile("b1", "s1", "PDF", () => Promise.resolve());
    return { asked, take };
  };
  const file = { error: null, format: "PDF", id: "f1", path: null };

  it("is waited for until the worker has made it", async () => {
    const { asked, take } = answering(
      { ...file, status: "QUEUED" },
      { ...file, status: "QUEUED" },
      { ...file, path: "/statement-files/abc", status: "READY" },
    );
    expect(await take()).toBe("/statement-files/abc");
    const files = "/businesses/b1/statements/s1/files";
    expect(asked).toEqual([
      `POST ${files}`,
      `GET ${files}/f1`,
      `GET ${files}/f1`,
    ]);
  });

  it("says why when it will not come", async () => {
    const { take } = answering({
      ...file,
      error: "STATEMENT_CHANGED",
      status: "FAILED",
    });
    await expect(take()).rejects.toMatchObject({ code: "STATEMENT_CHANGED" });
  });
});
