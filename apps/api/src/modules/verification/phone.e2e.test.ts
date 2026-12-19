import type { AddressInfo } from "node:net";

import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import { createManage } from "../../../../mobile/src/lib/manage";
import {
  createOnboarding,
  placeFor,
} from "../../../../mobile/src/lib/onboarding";
import { createSession } from "../../../../mobile/src/lib/session";
import { ownerDb } from "../../../test/db";
import { TEST_TERMS } from "../../../test/legal";
import { lastCode, newPhone } from "../../../test/person";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  approveApplication,
  requestMoreInformation,
  startReview,
} from "./index";

/*
 * The phone's own onboarding code against the real API over HTTP (build
 * plan 1.2): only the screens and the camera are missing.
 */
const server = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
}).listen(0);
let baseUrl = "";

beforeAll(() => {
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  server.close();
  await Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]);
});

const REVIEWER = { operatorId: null };

/** A photo as the phone sends it: a JPEG in a Blob. */
const photo = () =>
  new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64)], {
    type: "image/jpeg",
  });

/** A person signed up on a phone, with the phone's onboarding client. */
async function owner() {
  const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  let stored: null | string = null;
  const installationId = randomUUID();
  const session = createSession({
    api: createApi({
      appVersion: "0.1.0",
      baseUrl,
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("X-Forwarded-For", ip);
        return fetch(input, { ...init, headers });
      },
      timeoutMs: 15_000,
    }),
    installationId: () => Promise.resolve(installationId),
    vault: {
      get: () => Promise.resolve(stored),
      set: (value) => {
        stored = value;
        return Promise.resolve();
      },
    },
  });
  const phone = newPhone();
  await session.sendCode(phone, "SIGN_UP");
  await session.signUp({
    code: lastCode(phone),
    password: "kofi1234",
    phone,
  });
  return Object.assign(createOnboarding(session), {
    manage: createManage(session),
    phone,
  });
}

/** What the send button does: accept the terms the phone was shown. */
async function send(app: Awaited<ReturnType<typeof owner>>, id: string) {
  const terms = await app.legal("TERMS");
  expect(terms?.version).toBe(TEST_TERMS);
  return app.submit(id, terms?.version ?? "");
}

describe("a phone starting a business", () => {
  it("opens the counter as soon as the shop is named, then sends its verification details and is approved", async () => {
    const app = await owner();
    expect(placeFor(await app.memberships())).toEqual({
      businessId: null,
      place: "APPLY",
    });

    const businessId = await app.start({
      category: "MARKET",
      name: "Adwoa's Provisions",
      network: "MTN",
      termsVersion: TEST_TERMS,
    });
    // Selling starts here: nothing waits on Omari.
    expect(placeFor(await app.memberships())).toEqual({
      businessId,
      place: "HOME",
    });
    expect((await app.view(businessId)).wallet).toEqual({
      msisdn: app.phone,
      network: "MTN",
      verified: true,
    });
    await app.saveBranch(businessId, {
      digitalAddress: null,
      location: "Makola Market, shed 14",
      name: "Main shop",
      point: null,
    });
    await app.saveGhanaCard(businessId, "GHA-123456789-0");
    await app.upload(businessId, "GHANA_CARD_FRONT", photo());
    await app.upload(businessId, "GHANA_CARD_BACK", photo());
    await app.upload(businessId, "SELFIE", photo());
    const nearly = await app.upload(businessId, "TRADING_PLACE", photo());
    expect(nearly.missing).toEqual([]);
    expect(nearly.ghanaCard).toBe("GHA-******789-0");

    // Left unsent past its day, the counter shuts by the phone's own clock.
    const [mine] = await app.memberships();
    if (!mine) throw new Error("no business");
    const late = new Date(Date.parse(mine.verificationDueAt) + 1000);
    expect(placeFor([mine], late).place).toBe("APPLY");

    const waiting = await send(app, businessId);
    expect(waiting.business.status).toBe("SUBMITTED");
    expect(waiting.editable).toEqual([]);
    // Sent, it sells on while Omari checks, however late the day.
    expect(placeFor(await app.memberships(), late).place).toBe("HOME");

    await startReview(REVIEWER, businessId);
    await approveApplication(REVIEWER, businessId);

    expect(placeFor(await app.memberships())).toEqual({
      businessId,
      place: "HOME",
    });
  });

  it("is told what the reviewer needs, changes only that, and sends again", async () => {
    const app = await owner();
    const businessId = await app.start({
      category: "RETAIL",
      name: "Kofi Electricals",
      network: "MTN",
      termsVersion: TEST_TERMS,
    });
    await app.saveBranch(businessId, {
      digitalAddress: "GA-183-8164",
      location: "Kaneshie",
      name: "Main shop",
      point: { latitude: 5.5658, longitude: -0.2358 },
    });
    await app.saveGhanaCard(businessId, "GHA-123456789-0");
    for (const kind of [
      "GHANA_CARD_FRONT",
      "GHANA_CARD_BACK",
      "SELFIE",
      "TRADING_PLACE",
    ] as const)
      await app.upload(businessId, kind, photo());
    await send(app, businessId);
    await startReview(REVIEWER, businessId);

    await requestMoreInformation(REVIEWER, businessId, {
      message: "The back of the card is blurred. Take it again.",
      steps: ["GHANA_CARD"],
    });

    const asked = await app.view(businessId);
    expect(asked.business.status).toBe("NEEDS_INFO");
    expect(asked.editable).toEqual(["GHANA_CARD"]);
    expect(asked.reviewNote).toBe(
      "The back of the card is blurred. Take it again.",
    );
    await expect(
      app.upload(businessId, "SELFIE", photo()),
    ).rejects.toMatchObject({ code: "APPLICATION_LOCKED" });
    await app.upload(businessId, "GHANA_CARD_BACK", photo());
    expect((await send(app, businessId)).business.status).toBe("SUBMITTED");
  });

  it("closes its business with a fresh code, then deletes the account", async () => {
    const app = await owner();
    const businessId = await app.start({
      category: "FOOD",
      name: "Auntie Esi's Kitchen",
      network: "MTN",
      termsVersion: TEST_TERMS,
    });
    await expect(app.manage.closeBusiness(businessId)).rejects.toMatchObject({
      code: "STEP_UP_REQUIRED",
    });
    // The sign-up code was sent a moment ago; let the resend timer pass.
    await ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${app.phone}`;
    await app.manage.requestStepUp();
    await app.manage.stepUp(lastCode(app.phone));

    await app.manage.closeBusiness(businessId);
    expect(placeFor(await app.memberships())).toEqual({
      businessId: null,
      place: "APPLY",
    });

    await app.manage.deleteAccount();
    await expect(app.memberships()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("is told plainly when a file is not a photo", async () => {
    const app = await owner();
    const businessId = await app.start({
      category: "FOOD",
      name: "Auntie Ama's Kitchen",
      network: "MTN",
      termsVersion: TEST_TERMS,
    });

    await expect(
      app.upload(
        businessId,
        "SELFIE",
        new Blob(["<html>"], { type: "image/jpeg" }),
      ),
    ).rejects.toMatchObject({
      code: "FILE_REJECTED",
      message: "This file cannot be used. Take the photo again.",
    });
  });
});
