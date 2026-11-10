import type { LegalDocumentView } from "@omari/core";

import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { TEST_TERMS } from "../../../test/legal";
import { caller } from "../../../test/person";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

interface Row {
  acceptances: number;
  id: string;
  inForce: boolean;
  kind: string;
  publishedBy: null | string;
  version: string;
}

// Only the privacy notice is published here: the terms in force are shared
// with every test file that sends an application while this one runs.
const version = () => `p-${randomBytes(6).toString("hex")}`;

describe("the legal texts", () => {
  it("gives anyone the terms in force, and nothing for a text that does not exist", async () => {
    const anyone = caller(app);
    const terms = (await anyone.get("/legal/terms").expect(200))
      .body as LegalDocumentView;
    expect(terms).toMatchObject({ kind: "TERMS", version: TEST_TERMS });
    expect(terms.body.length).toBeGreaterThan(0);
    expect(Date.parse(terms.publishedAt)).not.toBeNaN();

    await anyone.get("/legal/cookies").expect(400);
  });

  it("publishes a version that is in force at once, names who published it, and audits it", async () => {
    const admin = await signedInOperator(app);
    const first = version();
    const body =
      "# Privacy\n\nWhat we keep and why.\n\n- Your number\n- Your sales";

    const made = await admin.as
      .post("/legal", { body, kind: "PRIVACY", version: first })
      .expect(201);
    const { id } = made.body as { id: string };

    const shown = (await caller(app).get("/legal/privacy").expect(200))
      .body as LegalDocumentView;
    // Another run of this file may publish beside this one; the newest wins.
    expect(shown.kind).toBe("PRIVACY");
    const listed = (await admin.as.get("/legal").expect(200)).body as {
      versions: Row[];
    };
    const row = listed.versions.find((entry) => entry.id === id);
    expect(row).toMatchObject({
      acceptances: 0,
      kind: "PRIVACY",
      version: first,
    });
    expect(row?.publishedBy).not.toBeNull();
    expect(
      listed.versions.filter(
        (entry) => entry.kind === "PRIVACY" && entry.inForce,
      ),
    ).toHaveLength(1);
    expect((await admin.as.get(`/legal/${id}`).expect(200)).body).toEqual({
      body,
    });
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "legal.published", resourceId: id },
    });
    expect(audit).toMatchObject({
      actorId: admin.id,
      after: { characters: body.length, kind: "PRIVACY", version: first },
    });

    // A version is published once: the same name again is refused.
    expect(
      code(
        await admin.as
          .post("/legal", {
            body: "Other words",
            kind: "PRIVACY",
            version: first,
          })
          .expect(409),
      ),
    ).toBe("CONFLICT");
    const kept = await opsDb.legalDocument.findUniqueOrThrow({ where: { id } });
    expect(kept.body).toBe(body);
  });

  it("counts the businesses that accepted each version of the terms", async () => {
    const admin = await signedInOperator(app);
    const listed = (await admin.as.get("/legal").expect(200)).body as {
      versions: Row[];
    };
    const terms = listed.versions.find((row) => row.version === TEST_TERMS);
    expect(terms).toMatchObject({ inForce: true, kind: "TERMS" });
    expect(terms?.acceptances).toBe(
      await opsDb.verificationCase.count({
        where: { termsVersion: TEST_TERMS },
      }),
    );
  });

  it("refuses a text with no words, a version with spaces, and a kind that does not exist", async () => {
    const admin = await signedInOperator(app);
    const good = { body: "Words", kind: "PRIVACY", version: version() };
    for (const bad of [
      { ...good, body: "  " },
      { ...good, version: "two words" },
      { ...good, kind: "COOKIES" },
      { ...good, extra: true },
    ])
      await admin.as.post("/legal", bad).expect(400);
  });

  it("is for operators whose role publishes legal texts", async () => {
    const reviewer = await signedInOperator(
      app,
      await roleWith(["verification.review", "settings.manage"]),
    );
    const input = { body: "Words", kind: "PRIVACY", version: version() };

    expect(code(await reviewer.as.get("/legal").expect(403))).toBe("FORBIDDEN");
    expect(code(await reviewer.as.post("/legal", input).expect(403))).toBe(
      "FORBIDDEN",
    );
    await caller(app).post("/console/legal", input).expect(401);
    expect(
      await opsDb.legalDocument.count({ where: { version: input.version } }),
    ).toBe(0);
  });
});
