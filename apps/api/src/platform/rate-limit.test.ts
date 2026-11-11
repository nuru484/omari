import express from "express";
import { randomInt, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { errorHandler } from "./errors";
import { claim, closeRateLimits, limitOpenWrites } from "./rate-limit";
import { SETTINGS } from "./settings";

// The shared database has this limit as wide as it goes, so the suite's
// many payments from one address are not stopped; here it is the real one.
vi.mock("./settings", async (original) => {
  const actual = await original<typeof import("./settings")>();
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      Promise.resolve(actual.SETTINGS[key].default),
  };
});

afterAll(closeRateLimits);

describe("claim", () => {
  it("gives exactly the limit when tries arrive together", async () => {
    const key = `test:${randomUUID()}`;
    const claims = await Promise.all(
      Array.from({ length: 20 }, () => claim(key, 5, 3600)),
    );

    expect(claims.filter((made) => made !== null)).toHaveLength(5);
  });

  it("gives a place back when it is released, and counts keys apart", async () => {
    const key = `test:${randomUUID()}`;
    const first = await claim(key, 1, 3600);
    expect(await claim(key, 1, 3600)).toBeNull();
    expect(await claim(`test:${randomUUID()}`, 1, 3600)).not.toBeNull();

    await first?.release();

    expect(await claim(key, 1, 3600)).not.toBeNull();
  });
});

describe("limitOpenWrites", () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(limitOpenWrites);
  app.all(/.*/, (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler);
  const address = () =>
    `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  const limit = SETTINGS["limits.open_writes_per_minute.address"].default;

  it("stops one address past the limit on the routes open to anyone, and no other address", async () => {
    const send = (from: string) =>
      request(app).post("/auth/sign-in").set("X-Forwarded-For", from);
    const minute = () => Math.floor(Date.now() / 60_000);
    // The count starts again each minute. A burst that ran across the turn
    // of one proves nothing, so it is sent again, from another address.
    let answers: Awaited<ReturnType<typeof send>>[];
    for (;;) {
      const ip = address();
      const began = minute();
      answers = await Promise.all(
        Array.from({ length: limit + 10 }, () => send(ip)),
      );
      if (minute() === began) break;
    }

    expect(answers.filter(({ status }) => status === 204)).toHaveLength(limit);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(10);
    await send(address()).expect(204);
  });

  it("leaves reads, signed-in routes and providers' webhooks alone", async () => {
    const ip = address();
    for (const [method, path] of [
      ["get", "/pay/abc"],
      ["post", "/businesses/1/sales"],
      ["post", "/webhooks/memory"],
      ["post", "/ussd/memory"],
    ] as const)
      for (const answer of await Promise.all(
        Array.from({ length: limit + 5 }, () =>
          request(app)[method](path).set("X-Forwarded-For", ip),
        ),
      ))
        expect(answer.status).toBe(204);
  });
});
