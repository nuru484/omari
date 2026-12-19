import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { clientAddress } from "./client-address";

const KEY = "k".repeat(40);

function app(key: string | undefined) {
  const made = express();
  made.use(clientAddress(key));
  made.get("/ip", (req, res) => {
    res.json({ ip: req.ip });
  });
  return made;
}

const seen = async (key: string | undefined, headers: Record<string, string>) =>
  ((await request(app(key)).get("/ip").set(headers)).body as { ip: string }).ip;

describe("clientAddress", () => {
  it("takes the visitor's address from the web when it shows the key", async () => {
    expect(
      await seen(KEY, {
        "x-omari-client": "154.160.1.9",
        "x-omari-proxy-key": KEY,
      }),
    ).toBe("154.160.1.9");
  });

  it("keeps the caller's own address when the key is wrong or missing", async () => {
    const own = await seen(KEY, {});
    expect(
      await seen(KEY, {
        "x-omari-client": "154.160.1.9",
        "x-omari-proxy-key": "k".repeat(39) + "x",
      }),
    ).toBe(own);
    expect(await seen(KEY, { "x-omari-client": "154.160.1.9" })).toBe(own);
  });

  it("trusts nobody when no key is set", async () => {
    const own = await seen(undefined, {});
    expect(
      await seen(undefined, {
        "x-omari-client": "154.160.1.9",
        "x-omari-proxy-key": "",
      }),
    ).toBe(own);
  });

  it("ignores what is not an address", async () => {
    const own = await seen(KEY, {});
    expect(
      await seen(KEY, {
        "x-omari-client": "154.160.1.9, 10.0.0.1",
        "x-omari-proxy-key": KEY,
      }),
    ).toBe(own);
  });
});
