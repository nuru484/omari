import { AppError } from "@omari/core";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createApp } from "./app";

const app = createApp({
  mount: (app) => {
    app.post("/echo", (req, res) => {
      res.json(z.strictObject({ name: z.string() }).parse(req.body));
    });
    app.get("/refused", () => {
      throw new AppError("SALE_EXPIRED", "sale s1 expired at 12:00");
    });
    app.get("/broken", async () => {
      await Promise.resolve();
      throw new Error("connection to 10.0.0.5 refused at select * from secret");
    });
  },
  ready: () => Promise.resolve(true),
});

describe("health and readiness", () => {
  it("answers health without touching dependencies", async () => {
    await request(app).get("/health").expect(200, { status: "ok" });
  });

  it("is ready only when the check passes", async () => {
    await request(app).get("/ready").expect(200, { status: "ready" });
    const down = createApp({ ready: () => Promise.resolve(false) });
    await request(down).get("/ready").expect(503, { status: "unavailable" });
    const failing = createApp({
      ready: () => Promise.reject(new Error("db down")),
    });
    await request(failing).get("/ready").expect(503);
  });
});

describe("request id", () => {
  it("keeps a well-formed incoming id and replaces anything else", async () => {
    const kept = await request(app)
      .get("/health")
      .set("x-request-id", "abc-12345678");
    expect(kept.headers["x-request-id"]).toBe("abc-12345678");
    const replaced = await request(app)
      .get("/health")
      .set("x-request-id", "bad id <script>");
    expect(replaced.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("error envelope", () => {
  it("answers an unknown route with NOT_FOUND and the request id", async () => {
    const res = await request(app).get("/nowhere").expect(404);
    expect(res.body).toEqual({
      code: "NOT_FOUND",
      message: "We could not find that.",
      requestId: res.headers["x-request-id"],
    });
  });

  it("maps an AppError to its status and plain message, not its log message", async () => {
    const res = await request(app).get("/refused").expect(410);
    expect(res.body).toMatchObject({
      code: "SALE_EXPIRED",
      message: "This sale has expired. Ask the shop for a new one.",
    });
    expect(JSON.stringify(res.body)).not.toContain("12:00");
  });

  it("refuses malformed JSON and unknown keys as VALIDATION_FAILED", async () => {
    await request(app)
      .post("/echo")
      .set("content-type", "application/json")
      .send("{not json")
      .expect(400)
      .expect((res) => {
        expect(res.body.code).toBe("VALIDATION_FAILED");
      });
    const res = await request(app)
      .post("/echo")
      .send({ extra: 1, name: "Ama" })
      .expect(400);
    expect(res.body).toMatchObject({
      code: "VALIDATION_FAILED",
      details: [{ path: "" }],
    });
  });

  it("refuses a body over 100 kB", async () => {
    await request(app)
      .post("/echo")
      .send({ name: "x".repeat(110_000) })
      .expect(400)
      .expect((res) => {
        expect(res.body.code).toBe("VALIDATION_FAILED");
      });
  });

  it("hides the cause of an unexpected failure", async () => {
    const res = await request(app).get("/broken").expect(500);
    expect(res.body).toEqual({
      code: "INTERNAL",
      message: "Something went wrong on our side. Try again.",
      requestId: res.headers["x-request-id"],
    });
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
