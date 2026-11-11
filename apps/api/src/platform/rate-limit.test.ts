import express from "express";
import { randomInt, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { errorHandler } from "./errors";
import { claim, closeRateLimits, limitOpenWrites } from "./rate-limit";
import { SETTINGS } from "./settings";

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
    // The count starts again each minute: a burst is not sent across the turn of one.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 3_000) await new Promise((done) => setTimeout(done, left + 50));
    const ip = address();
    const send = (from: string) =>
      request(app).post("/auth/sign-in").set("X-Forwarded-For", from);
    const answers = await Promise.all(
      Array.from({ length: limit + 10 }, () => send(ip)),
    );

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
