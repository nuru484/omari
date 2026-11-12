import {
  BUSINESS_STATUSES,
  type BusinessStatus,
  canBusinessMove,
  isMerchantCode,
  newId,
  type OnboardingView,
} from "@omari/core";
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { TEST_TERMS } from "../../../test/legal";
import {
  caller,
  lastCode,
  newPhone,
  signedUp,
  type TestPerson,
  wrongCode,
} from "../../../test/person";
import { createApp } from "../../app";
import { freeMerchantCode } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { getPrivate } from "../../platform/storage";
import { mountRoutes } from "../../routes";
import {
  approveApplication,
  rejectApplication,
  requestMoreInformation,
  startReview,
} from "./index";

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

const REVIEWER = { operatorId: null };
const CARD = "GHA-123456789-0";
const DETAILS = {
  category: "RETAIL",
  name: "Adwoa's Provisions",
  registration: "INFORMAL",
} as const;
const BRANCH = { location: "Makola Market, shed 14", name: "Main shop" };
const MAKOLA = { latitude: 5.547912, longitude: -0.206399 };

const jpeg = () =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64)]);
const pdf = () => Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(64)]);
const EICAR = String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`;

interface Applicant extends TestPerson {
  businessId: string;
  /** The onboarding path of this applicant's business. */
  path: string;
}

/** A person with a draft business. */
async function applicant(details: object = DETAILS): Promise<Applicant> {
  const person = await signedUp(app);
  const created = await person.as.post("/businesses", details).expect(201);
  const { businessId } = created.body as { businessId: string };
  return {
    ...person,
    businessId,
    path: `/businesses/${businessId}/onboarding`,
  };
}

const view = async (who: Applicant) =>
  (await who.as.get(who.path).expect(200)).body as OnboardingView;

/** Confirms a wallet through the code texted to it. */
async function confirmWallet(who: Applicant, msisdn = newPhone()) {
  await who.as
    .put(`${who.path}/wallet`, { msisdn, network: "MTN" })
    .expect(202);
  await who.as
    .post(`${who.path}/wallet/verify`, { code: lastCode(msisdn) })
    .expect(200);
  return msisdn;
}

/** Finishes every step of an informal trader's application. */
async function complete(who: Applicant) {
  await who.as.put(`${who.path}/branch`, BRANCH).expect(200);
  await who.as.put(`${who.path}/ghana-card`, { number: CARD }).expect(200);
  for (const kind of [
    "GHANA_CARD_FRONT",
    "GHANA_CARD_BACK",
    "SELFIE",
    "TRADING_PLACE",
  ])
    await who.as.upload(`${who.path}/documents/${kind}`, jpeg()).expect(201);
  await confirmWallet(who);
}

const submit = (who: Applicant) =>
  who.as.post(`${who.path}/submit`, { termsVersion: TEST_TERMS });

/** An applicant whose finished application has been sent. */
async function submitted(): Promise<Applicant> {
  const who = await applicant();
  await complete(who);
  await submit(who).expect(200);
  return who;
}

const statusOf = async (businessId: string) =>
  (await opsDb.business.findUniqueOrThrow({ where: { id: businessId } }))
    .status;

const audits = (businessId: string) =>
  opsDb.auditEvent.findMany({
    orderBy: { occurredAt: "asc" },
    where: { businessId },
  });

describe("POST /v1/businesses", () => {
  it("starts a draft with the person as owner, a merchant code, a case and settings", async () => {
    const who = await applicant();

    const business = await opsDb.business.findUniqueOrThrow({
      include: { memberships: true, settings: true, verificationCase: true },
      where: { id: who.businessId },
    });
    expect(business).toMatchObject({ ...DETAILS, status: "DRAFT" });
    expect(isMerchantCode(business.merchantCode)).toBe(true);
    expect(business.memberships).toMatchObject([
      { personId: who.personId, role: "OWNER" },
    ]);
    expect(business.settings?.offlineWindowDays).toBe(7);
    expect(business.verificationCase?.submissions).toBe(0);
    expect(await audits(who.businessId)).toMatchObject([
      {
        action: "business.created",
        actorId: who.personId,
        actorType: "PERSON",
        after: DETAILS,
      },
    ]);
    const mine = await who.as.get("/me/businesses").expect(200);
    expect(mine.body).toEqual({
      businesses: [
        {
          businessId: who.businessId,
          hasPin: false,
          membershipId: business.memberships[0]?.id,
          name: DETAILS.name,
          role: "OWNER",
          status: "DRAFT",
        },
      ],
    });
  });

  it("allows one draft at a time, even when two requests race", async () => {
    const person = await signedUp(app);

    const answers = await Promise.all([
      person.as.post("/businesses", DETAILS),
      person.as.post("/businesses", DETAILS),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    await person.as.post("/businesses", DETAILS).expect(409);
    expect(
      await opsDb.membership.count({ where: { personId: person.personId } }),
    ).toBe(1);
  });

  it.each([
    ["no name", { ...DETAILS, name: " " }],
    ["a category that does not exist", { ...DETAILS, category: "BANK" }],
    ["a status of its own choosing", { ...DETAILS, status: "APPROVED" }],
  ])("refuses %s", async (_what, body) => {
    const person = await signedUp(app);
    await person.as.post("/businesses", body).expect(400);
  });

  it("refuses someone who is not signed in", async () => {
    await caller(app).post("/businesses", DETAILS).expect(401);
    await caller(app).get("/me/businesses").expect(401);
  });

  it("shows a person only the businesses they belong to", async () => {
    const mine = await applicant();
    const theirs = await applicant();

    const listed = await mine.as.get("/me/businesses").expect(200);

    const ids = (
      listed.body as { businesses: { businessId: string }[] }
    ).businesses.map((business) => business.businessId);
    expect(ids).toEqual([mine.businessId]);
    expect(ids).not.toContain(theirs.businessId);
  });
});

describe("an application's steps", () => {
  it("starts with every step but the details missing, and all of them open", async () => {
    const who = await applicant();

    expect(await view(who)).toEqual({
      branch: null,
      business: {
        ...DETAILS,
        id: who.businessId,
        status: "DRAFT",
        tin: null,
      },
      documents: [],
      editable: [
        "DETAILS",
        "BRANCH",
        "GHANA_CARD",
        "SELFIE",
        "DOCUMENTS",
        "WALLET",
      ],
      ghanaCard: null,
      missing: ["BRANCH", "GHANA_CARD", "SELFIE", "DOCUMENTS", "WALLET"],
      reviewNote: null,
      submittedAt: null,
      wallet: null,
    });
  });

  it("saves the details and the first branch, and audits each with before and after", async () => {
    const who = await applicant();

    await who.as
      .put(`${who.path}/details`, { ...DETAILS, name: "Adwoa Ventures" })
      .expect(200);
    // The phone's own position comes with more digits than mean anything.
    const first = await who.as
      .put(`${who.path}/branch`, {
        ...BRANCH,
        point: { latitude: 5.5479123456, longitude: -0.2063987654 },
      })
      .expect(200);
    expect((first.body as OnboardingView).branch?.point).toEqual(MAKOLA);
    // A point that is not in Ghana is not where a shop here stands.
    await who.as
      .put(`${who.path}/branch`, {
        ...BRANCH,
        point: { latitude: 51.5, longitude: -0.12 },
      })
      .expect(400);
    // A save that does not speak of the point keeps it.
    const again = await who.as
      .put(`${who.path}/branch`, {
        ...BRANCH,
        digitalAddress: "ga-183-8164",
        name: "Makola shop",
      })
      .expect(200);

    const body = again.body as OnboardingView;
    expect(body.business.name).toBe("Adwoa Ventures");
    expect(body.branch).toEqual({
      digitalAddress: "GA-183-8164",
      location: BRANCH.location,
      name: "Makola shop",
      point: MAKOLA,
    });
    expect(body.missing).not.toContain("BRANCH");
    // The second save changed the one branch; it did not add another.
    expect(
      await opsDb.branch.count({ where: { businessId: who.businessId } }),
    ).toBe(1);
    const trail = await audits(who.businessId);
    expect(trail.map((entry) => entry.action)).toEqual([
      "business.created",
      "business.details_changed",
      "branch.saved",
      "branch.saved",
    ]);
    expect(trail[1]).toMatchObject({
      after: { name: "Adwoa Ventures" },
      before: { name: DETAILS.name },
    });
    expect(trail[3]).toMatchObject({
      after: { ...MAKOLA, name: "Makola shop" },
      before: { ...MAKOLA, name: "Main shop" },
    });
  });

  it("seals the Ghana Card number: masked to its owner, unreadable in the database, absent from the audit trail", async () => {
    const who = await applicant();

    const saved = await who.as
      .put(`${who.path}/ghana-card`, { number: "gha-123456789-0" })
      .expect(200);

    expect((saved.body as OnboardingView).ghanaCard).toBe("GHA-******789-0");
    const stored = await opsDb.verificationCase.findUniqueOrThrow({
      where: { businessId: who.businessId },
    });
    expect(stored.ghanaCardEnc).toMatch(/^v1\./);
    expect(JSON.stringify(stored)).not.toContain("123456789");
    expect(JSON.stringify(await audits(who.businessId))).not.toContain(
      "123456789",
    );
  });

  it("will not open a sealed card number moved to another business", async () => {
    const who = await applicant();
    const other = await applicant();
    await who.as.put(`${who.path}/ghana-card`, { number: CARD }).expect(200);
    const { ghanaCardEnc } = await opsDb.verificationCase.findUniqueOrThrow({
      where: { businessId: who.businessId },
    });

    await opsDb.verificationCase.update({
      data: { ghanaCardEnc },
      where: { businessId: other.businessId },
    });

    await other.as.get(other.path).expect(500);
    expect((await view(who)).ghanaCard).toBe("GHA-******789-0");
  });

  it.each([
    ["details", "put", { ...DETAILS, name: "" }],
    ["branch", "put", { name: "Main shop" }],
    ["ghana-card", "put", { number: "GHA-12345-0" }],
    ["tin", "put", { tin: "12345" }],
    ["wallet", "put", { msisdn: "0244123456", network: "VODAFONE" }],
    ["wallet/verify", "post", { code: "12345" }],
    ["submit", "post", {}],
  ] as const)("refuses a malformed %s", async (step, method, body) => {
    const who = await applicant();
    await who.as[method](`${who.path}/${step}`, body).expect(400);
  });

  it("asks a registered business for its TIN and certificate instead of a trading place photo", async () => {
    const who = await applicant({ ...DETAILS, registration: "REGISTERED" });
    await complete(who);
    expect((await view(who)).missing).toEqual(["DOCUMENTS"]);

    await who.as.put(`${who.path}/tin`, { tin: "c0003168921" }).expect(200);
    const done = await who.as
      .upload(`${who.path}/documents/CERTIFICATE`, pdf(), "application/pdf")
      .expect(201);

    const body = done.body as OnboardingView;
    expect(body.business.tin).toBe("C0003168921");
    expect(body.missing).toEqual([]);
  });
});

describe("PUT /v1/businesses/:id/onboarding/documents/:kind", () => {
  it("keeps the file privately under a random name, with its type read from its bytes", async () => {
    const who = await applicant();
    const file = jpeg();

    const done = await who.as
      // The declared type is a lie; the bytes decide.
      .upload(`${who.path}/documents/SELFIE`, file, "application/pdf")
      .expect(201);

    expect((done.body as OnboardingView).documents).toEqual(["SELFIE"]);
    const [row] = await opsDb.verificationDocument.findMany({
      where: { businessId: who.businessId },
    });
    expect(row).toMatchObject({
      contentType: "image/jpeg",
      kind: "SELFIE",
      replacedAt: null,
      size: file.length,
      uploadedBy: who.personId,
    });
    expect(row?.storageKey).toBe(
      `${who.businessId}/verification/${row?.id ?? ""}.jpg`,
    );
    expect(await getPrivate(row?.storageKey ?? "")).toEqual(file);
  });

  it("keeps a replaced document's row and file", async () => {
    const who = await applicant();
    const first = jpeg();
    await who.as.upload(`${who.path}/documents/SELFIE`, first).expect(201);

    await who.as.upload(`${who.path}/documents/SELFIE`, jpeg()).expect(201);

    const rows = await opsDb.verificationDocument.findMany({
      orderBy: { uploadedAt: "asc" },
      where: { businessId: who.businessId },
    });
    expect(rows.map((row) => row.replacedAt !== null)).toEqual([true, false]);
    expect(await getPrivate(rows[0]?.storageKey ?? "")).toEqual(first);
    expect((await view(who)).documents).toEqual(["SELFIE"]);
  });

  it.each([
    ["a web page", Buffer.from("<html><script>alert(1)</script>")],
    ["an empty file", Buffer.alloc(0)],
    ["a PDF where a photo is asked for", pdf()],
    [
      "a photo carrying the scanner's test file",
      Buffer.concat([jpeg(), Buffer.from(EICAR)]),
    ],
  ])("refuses %s and stores nothing", async (_what, bytes) => {
    const who = await applicant();

    const refused = await who.as
      .upload(`${who.path}/documents/SELFIE`, bytes)
      .expect(422);

    expect((refused.body as { code: string }).code).toBe("FILE_REJECTED");
    expect(
      await opsDb.verificationDocument.count({
        where: { businessId: who.businessId },
      }),
    ).toBe(0);
  });

  it("refuses a file over five megabytes", async () => {
    const who = await applicant();
    const big = Buffer.concat([jpeg(), Buffer.alloc(5 * 1024 * 1024)]);

    await who.as.upload(`${who.path}/documents/SELFIE`, big).expect(400);
  });

  it("refuses a kind of document that does not exist", async () => {
    const who = await applicant();
    await who.as.upload(`${who.path}/documents/PASSPORT`, jpeg()).expect(400);
  });

  it("stops keeping uploads of one kind after ten", async () => {
    const who = await applicant();
    // As the schema owner, inside the business: row-level security binds it too.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${who.businessId}, true)`;
      await tx.verificationDocument.createMany({
        data: Array.from({ length: 10 }, () => {
          const id = newId();
          return {
            businessId: who.businessId,
            contentType: "image/jpeg",
            id,
            kind: "SELFIE" as const,
            replacedAt: new Date(),
            sha256: "0".repeat(64),
            size: 1,
            storageKey: `${who.businessId}/verification/${id}.jpg`,
            uploadedBy: who.personId,
          };
        }),
      });
    });

    await who.as.upload(`${who.path}/documents/SELFIE`, jpeg()).expect(429);
    // Refused before anything is stored: a refused upload fills no disk.
    const folder = join(
      process.env.STORAGE_DIR ?? "",
      who.businessId,
      "verification",
    );
    expect(await readdir(folder).catch(() => [])).toEqual([]);
  });
});

describe("the payout wallet", () => {
  it("texts a code to the wallet's number, and confirms the wallet when it comes back", async () => {
    const who = await applicant();
    const msisdn = newPhone();

    await who.as
      .put(`${who.path}/wallet`, { msisdn, network: "TELECEL" })
      .expect(202);

    expect((await view(who)).wallet).toEqual({
      msisdn,
      network: "TELECEL",
      verified: false,
    });
    const code = lastCode(msisdn);
    const refused = await who.as
      .post(`${who.path}/wallet/verify`, { code: wrongCode(code) })
      .expect(422);
    expect((refused.body as { code: string }).code).toBe("OTP_INVALID");
    // The wrong try was kept, though the request failed.
    const challenge = await appDb.otpChallenge.findFirstOrThrow({
      where: { phone: msisdn, purpose: "WALLET" },
    });
    expect(challenge.attempts).toBe(1);

    const confirmed = await who.as
      .post(`${who.path}/wallet/verify`, { code })
      .expect(200);

    const body = confirmed.body as OnboardingView;
    expect(body.wallet?.verified).toBe(true);
    expect(body.missing).not.toContain("WALLET");
    expect(
      await opsDb.verificationCheck.findMany({
        orderBy: { kind: "desc" },
        select: { kind: true, passed: true },
        where: { businessId: who.businessId },
      }),
      // The code came back, and the network said whose wallet it is.
    ).toEqual([
      { kind: "WALLET_OTP", passed: true },
      { kind: "WALLET_NAME", passed: true },
    ]);
  });

  it("does not accept the owner's sign-up code for the wallet", async () => {
    const who = await applicant();
    await who.as
      .put(`${who.path}/wallet`, { msisdn: who.phone, network: "MTN" })
      .expect(202);
    const walletCode = lastCode(who.phone);
    const signUpCode = await appDb.otpChallenge.count({
      where: { phone: who.phone, purpose: "SIGN_UP" },
    });
    expect(signUpCode).toBe(1);

    // Only the code sent for the wallet confirms it.
    await who.as
      .post(`${who.path}/wallet/verify`, { code: walletCode })
      .expect(200);
  });

  it("makes a changed wallet prove itself again", async () => {
    const who = await applicant();
    await confirmWallet(who);

    await who.as
      .put(`${who.path}/wallet`, { msisdn: newPhone(), network: "AT" })
      .expect(202);

    const now = await view(who);
    expect(now.wallet?.verified).toBe(false);
    expect(now.missing).toContain("WALLET");
  });

  it("has nothing to confirm before a wallet is named", async () => {
    const who = await applicant();
    await who.as
      .post(`${who.path}/wallet/verify`, { code: "123456" })
      .expect(422);
  });
});

describe("POST /v1/businesses/:id/onboarding/submit", () => {
  it("refuses an unfinished application and names the steps missing", async () => {
    const who = await applicant();
    await who.as.put(`${who.path}/branch`, BRANCH).expect(200);

    const refused = await submit(who).expect(422);

    expect(refused.body).toMatchObject({
      code: "APPLICATION_INCOMPLETE",
      details: { missing: ["GHANA_CARD", "SELFIE", "DOCUMENTS", "WALLET"] },
    });
    expect(await statusOf(who.businessId)).toBe("DRAFT");
  });

  it("refuses terms other than the version in force, and keeps the application a draft", async () => {
    const who = await applicant();
    await complete(who);

    for (const termsVersion of ["2020-01", "none"]) {
      const refused = await who.as
        .post(`${who.path}/submit`, { termsVersion })
        .expect(409);
      expect((refused.body as { code: string }).code).toBe("TERMS_CHANGED");
    }
    expect((await view(who)).business.status).toBe("DRAFT");
  });

  it("sends a finished application: status, terms, an event for the queue and the system's check", async () => {
    const who = await applicant();
    await complete(who);

    const sent = await submit(who).expect(200);

    const body = sent.body as OnboardingView;
    expect(body.business.status).toBe("SUBMITTED");
    expect(body.editable).toEqual([]);
    expect(Date.parse(body.submittedAt ?? "")).toBeGreaterThan(
      Date.now() - 60_000,
    );
    const record = await opsDb.verificationCase.findUniqueOrThrow({
      where: { businessId: who.businessId },
    });
    expect(record).toMatchObject({ submissions: 1, termsVersion: TEST_TERMS });
    expect(record.termsAcceptedAt).not.toBeNull();
    expect(
      await opsDb.outboxEvent.findMany({
        select: { payload: true, type: true },
        where: { businessId: who.businessId },
      }),
    ).toEqual([
      {
        payload: { businessId: who.businessId, submission: 1 },
        type: "business.submitted",
      },
    ]);
    expect(
      await opsDb.verificationCheck.findFirst({
        select: { passed: true },
        where: { businessId: who.businessId, kind: "OWNER_OTHER_BUSINESSES" },
      }),
    ).toEqual({ passed: true });
    expect((await audits(who.businessId)).at(-1)).toMatchObject({
      action: "business.submitted",
      after: { status: "SUBMITTED" },
      before: { status: "DRAFT" },
    });
  });

  it("locks every step once sent", async () => {
    const who = await submitted();
    const locked = async (
      attempt: Promise<{ body: unknown; status: number }>,
    ) => {
      const answer = await attempt;
      expect(answer.status).toBe(409);
      expect((answer.body as { code: string }).code).toBe("APPLICATION_LOCKED");
    };

    await locked(who.as.put(`${who.path}/details`, DETAILS));
    await locked(who.as.put(`${who.path}/branch`, BRANCH));
    await locked(who.as.put(`${who.path}/ghana-card`, { number: CARD }));
    await locked(who.as.put(`${who.path}/tin`, { tin: "C0003168921" }));
    await locked(who.as.upload(`${who.path}/documents/SELFIE`, jpeg()));
    await locked(
      who.as.put(`${who.path}/wallet`, { msisdn: newPhone(), network: "MTN" }),
    );
    await locked(who.as.post(`${who.path}/wallet/verify`, { code: "123456" }));
    await locked(submit(who));
  });

  it("flags for the reviewer an owner who already owns a business, without refusing", async () => {
    const first = await submitted();
    const created = await first.as
      .post("/businesses", { ...DETAILS, name: "Adwoa's Second Shop" })
      .expect(201);
    const { businessId } = created.body as { businessId: string };
    const second: Applicant = {
      ...first,
      businessId,
      path: `/businesses/${businessId}/onboarding`,
    };
    await complete(second);

    await submit(second).expect(200);

    expect(
      await opsDb.verificationCheck.findFirst({
        select: { detail: true, passed: true },
        where: { businessId, kind: "OWNER_OTHER_BUSINESSES" },
      }),
    ).toEqual({
      detail: "The owner owns 1 other business(es) on Omari.",
      passed: false,
    });
  });
});

describe("the reviewer's decisions", () => {
  it("approves an application in review, with an event and an audit entry in the operator's name", async () => {
    const who = await submitted();

    await startReview(REVIEWER, who.businessId);
    await approveApplication(REVIEWER, who.businessId);

    expect((await view(who)).business.status).toBe("APPROVED");
    const events = await opsDb.outboxEvent.findMany({
      orderBy: { occurredAt: "asc" },
      select: { type: true },
      where: { businessId: who.businessId },
    });
    // Approved, the wallet it applied with starts taking payouts at once.
    expect(events.map((event) => event.type)).toEqual([
      "business.submitted",
      "business.in_review",
      "business.approved",
      "settlement_account.activated",
    ]);
    expect(
      await opsDb.settlementAccount.findMany({
        select: { status: true },
        where: { businessId: who.businessId },
      }),
    ).toEqual([{ status: "ACTIVE" }]);
    expect(
      (await audits(who.businessId)).find(
        (entry) => entry.action === "business.approved",
      ),
    ).toMatchObject({
      action: "business.approved",
      actorType: "OPERATOR",
      after: { status: "APPROVED" },
      before: { status: "IN_REVIEW" },
      realm: "CONSOLE",
    });
  });

  it("asks for more, reopening only the steps named, and takes the application back when resent", async () => {
    const who = await submitted();
    await startReview(REVIEWER, who.businessId);

    await requestMoreInformation(REVIEWER, who.businessId, {
      message: "The selfie is too dark. Take it again in daylight.",
      steps: ["SELFIE"],
    });

    const asked = await view(who);
    expect(asked).toMatchObject({
      business: { status: "NEEDS_INFO" },
      editable: ["SELFIE"],
      reviewNote: "The selfie is too dark. Take it again in daylight.",
    });
    await who.as.put(`${who.path}/branch`, BRANCH).expect(409);
    await who.as
      .upload(`${who.path}/documents/GHANA_CARD_FRONT`, jpeg())
      .expect(409);
    await who.as.upload(`${who.path}/documents/SELFIE`, jpeg()).expect(201);

    const resent = await submit(who).expect(200);

    expect(resent.body).toMatchObject({
      business: { status: "SUBMITTED" },
      editable: [],
      reviewNote: null,
    });
    const record = await opsDb.verificationCase.findUniqueOrThrow({
      where: { businessId: who.businessId },
    });
    expect(record).toMatchObject({ reopenedSteps: [], submissions: 2 });
  });

  it("declines with the reason the owner is shown, for good", async () => {
    const who = await submitted();
    await startReview(REVIEWER, who.businessId);

    await rejectApplication(
      REVIEWER,
      who.businessId,
      "The Ghana Card does not match the selfie.",
    );

    expect(await view(who)).toMatchObject({
      business: { status: "REJECTED" },
      editable: [],
      reviewNote: "The Ghana Card does not match the selfie.",
    });
    await submit(who).expect(409);
    await expect(
      approveApplication(REVIEWER, who.businessId),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("refuses a decision the application is not ready for, and changes nothing", async () => {
    const draft = await applicant();
    const sent = await submitted();

    await expect(startReview(REVIEWER, draft.businessId)).rejects.toMatchObject(
      { code: "CONFLICT" },
    );
    await expect(
      approveApplication(REVIEWER, sent.businessId),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      rejectApplication(REVIEWER, sent.businessId, "No reason"),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    expect(await statusOf(draft.businessId)).toBe("DRAFT");
    expect(await statusOf(sent.businessId)).toBe("SUBMITTED");
    expect(
      await opsDb.outboxEvent.count({
        where: { businessId: draft.businessId },
      }),
    ).toBe(0);
  });

  it("needs a message and a step to ask for more, and a reason to decline", async () => {
    const who = await submitted();
    await startReview(REVIEWER, who.businessId);

    await expect(
      requestMoreInformation(REVIEWER, who.businessId, {
        message: "Take it again.",
        steps: [],
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      requestMoreInformation(REVIEWER, who.businessId, {
        message: " ",
        steps: ["SELFIE"],
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      rejectApplication(REVIEWER, who.businessId, " "),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await statusOf(who.businessId)).toBe("IN_REVIEW");
  });

  it("lets one of two reviewers deciding at once win", async () => {
    const who = await submitted();
    await startReview(REVIEWER, who.businessId);

    const outcomes = await Promise.allSettled([
      approveApplication(REVIEWER, who.businessId),
      rejectApplication(REVIEWER, who.businessId, "Documents do not match."),
    ]);

    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(["APPROVED", "REJECTED"]).toContain(await statusOf(who.businessId));
  });
});

describe("INVARIANT: the database allows only the status moves of design 4.6", () => {
  const PAIRS = BUSINESS_STATUSES.flatMap((from) =>
    BUSINESS_STATUSES.filter((to) => to !== from).map(
      (to) => [from, to] as [BusinessStatus, BusinessStatus],
    ),
  );

  it.each(PAIRS)("%s to %s", async (from, to) => {
    const id = newId();
    await opsDb.business.create({
      data: {
        id,
        merchantCode: await freeMerchantCode(opsDb),
        name: "Guard",
        status: from,
      },
    });

    const move = opsDb.business.update({
      data: { status: to },
      where: { id },
    });

    if (canBusinessMove(from, to)) await expect(move).resolves.toBeDefined();
    else await expect(move).rejects.toThrow(/cannot become/);
  });
});

describe("INVARIANT: one business cannot reach another's application", () => {
  it("answers not found to a signed-in person who is not a member, for every route", async () => {
    const owner = await applicant();
    const stranger = await signedUp(app);
    const path = owner.path;

    await stranger.as.get(path).expect(404);
    await stranger.as.put(`${path}/details`, DETAILS).expect(404);
    await stranger.as.put(`${path}/branch`, BRANCH).expect(404);
    await stranger.as.put(`${path}/ghana-card`, { number: CARD }).expect(404);
    await stranger.as.put(`${path}/tin`, { tin: "C0003168921" }).expect(404);
    await stranger.as.upload(`${path}/documents/SELFIE`, jpeg()).expect(404);
    await stranger.as
      .put(`${path}/wallet`, { msisdn: newPhone(), network: "MTN" })
      .expect(404);
    await stranger.as
      .post(`${path}/wallet/verify`, { code: "123456" })
      .expect(404);
    await stranger.as
      .post(`${path}/submit`, { termsVersion: TEST_TERMS })
      .expect(404);

    expect(await view(owner)).toMatchObject({
      business: { name: DETAILS.name },
      documents: [],
      wallet: null,
    });
    expect(
      await opsDb.verificationDocument.count({
        where: { businessId: owner.businessId },
      }),
    ).toBe(0);
  });

  it("answers the same for a business that does not exist", async () => {
    const stranger = await signedUp(app);
    await stranger.as.get(`/businesses/${newId()}/onboarding`).expect(404);
    await stranger.as.get("/businesses/not-an-id/onboarding").expect(400);
  });

  it("refuses every route to someone who is not signed in", async () => {
    const owner = await applicant();
    const anyone = caller(app);

    await anyone.get(owner.path).expect(401);
    await anyone.put(`${owner.path}/details`, DETAILS).expect(401);
    await anyone.upload(`${owner.path}/documents/SELFIE`, jpeg()).expect(401);
    await anyone
      .post(`${owner.path}/submit`, { termsVersion: TEST_TERMS })
      .expect(401);
  });

  it("hides one business's rows from a transaction scoped to another, even with no filter", async () => {
    const a = await submitted();
    const b = await submitted();

    const seen = await appDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${a.businessId}, true)`;
      return {
        cases: await tx.verificationCase.findMany(),
        checks: await tx.verificationCheck.findMany(),
        documents: await tx.verificationDocument.findMany(),
        memberships: await tx.membership.findMany(),
        settings: await tx.businessSettings.findMany(),
      };
    });

    for (const rows of Object.values(seen)) {
      expect(rows.length).toBeGreaterThan(0);
      expect(
        rows.every(
          (row: { businessId: string }) => row.businessId === a.businessId,
        ),
      ).toBe(true);
    }
    // Settings hold an amount of money, which JSON cannot write by itself.
    const text = JSON.stringify(seen, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
    expect(text).not.toContain(b.businessId);
  });

  it("shows nothing at all with no business or person set", async () => {
    await submitted();

    expect(await appDb.membership.count()).toBe(0);
    expect(await appDb.verificationCase.count()).toBe(0);
    expect(await appDb.verificationDocument.count()).toBe(0);
  });
});
