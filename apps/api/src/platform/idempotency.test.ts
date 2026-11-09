import { newId } from "@omari/core";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../app";
import { appDb } from "./db";
import { idempotent, sweepIdempotency } from "./idempotency";

let runs = 0;
let gate: Promise<void> = Promise.resolve();

const app = createApp({
  mount: (app) => {
    const scope = idempotent((req) => req.get("x-actor"), { required: true });
    app.post("/charge", scope, async (req, res) => {
      runs++;
      await gate;
      const body = req.body as { amount: string; fail?: boolean };
      if (body.fail) res.status(409).json({ code: "CONFLICT" });
      else res.status(201).json({ amount: body.amount, run: runs });
    });
  },
  ready: () => Promise.resolve(true),
});

const charge = (key: string, body: object, actor = "person-1") =>
  request(app)
    .post("/charge")
    .set("x-actor", actor)
    .set("idempotency-key", key)
    .send(body);

describe("idempotent", () => {
  it("runs once and replays the stored answer", async () => {
    const key = newId();
    const first = await charge(key, { amount: "500" }).expect(201);
    const again = await charge(key, { amount: "500" }).expect(201);
    expect(again.body).toEqual(first.body);
    expect(again.headers["idempotent-replayed"]).toBe("true");
  });

  it("refuses the same key with a different request", async () => {
    const key = newId();
    await charge(key, { amount: "500" }).expect(201);
    const res = await charge(key, { amount: "900" }).expect(422);
    expect(res.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("keeps keys apart per actor", async () => {
    const key = newId();
    const mine = await charge(key, { amount: "500" }, "person-1").expect(201);
    const theirs = await charge(key, { amount: "500" }, "person-2").expect(201);
    expect(theirs.body.run).not.toBe(mine.body.run);
  });

  it("tells a duplicate the first is still running", async () => {
    const key = newId();
    let open: () => void = () => undefined;
    gate = new Promise((resolve) => (open = resolve));
    const first = charge(key, { amount: "500" }).then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const res = await charge(key, { amount: "500" }).expect(409);
    expect(res.body.code).toBe("REQUEST_IN_PROGRESS");
    open();
    gate = Promise.resolve();
    expect((await first).status).toBe(201);
  });

  it("lets the key go when the request is refused", async () => {
    const key = newId();
    await charge(key, { amount: "500", fail: true }).expect(409);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await charge(key, { amount: "500", fail: true }).expect(409);
    expect(await appDb.idempotencyRecord.count({ where: { key } })).toBe(0);
  });

  it.each([
    ["no key", { "x-actor": "person-1" }, 400, "VALIDATION_FAILED"],
    [
      "a malformed key",
      { "idempotency-key": "short", "x-actor": "person-1" },
      400,
      "VALIDATION_FAILED",
    ],
    ["no actor", { "idempotency-key": newId() }, 401, "UNAUTHENTICATED"],
  ])("refuses %s", async (_case, headers, status, code) => {
    const res = await request(app)
      .post("/charge")
      .set(headers)
      .send({ amount: "1" })
      .expect(status);
    expect(res.body.code).toBe(code);
  });

  it("takes over a key past its time", async () => {
    const key = newId();
    await charge(key, { amount: "500" }).expect(201);
    await appDb.idempotencyRecord.updateMany({
      data: { expiresAt: new Date(0) },
      where: { key },
    });
    const res = await charge(key, { amount: "900" }).expect(201);
    expect(res.body.amount).toBe("900");
    expect(res.headers["idempotent-replayed"]).toBeUndefined();
  });

  it("sweeps records past their time", async () => {
    const key = newId();
    await charge(key, { amount: "500" }).expect(201);
    await appDb.idempotencyRecord.updateMany({
      data: { expiresAt: new Date(0) },
      where: { key },
    });
    expect(await sweepIdempotency()).toBeGreaterThan(0);
    expect(await appDb.idempotencyRecord.count({ where: { key } })).toBe(0);
  });
});
