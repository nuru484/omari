import type { AddressInfo } from "node:net";

import { emptyDraft, readDraft } from "@omari/core";
import { randomInt, randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import {
  createCatalogue,
  priceLine,
} from "../../../../mobile/src/lib/catalogue";
import { createSession } from "../../../../mobile/src/lib/session";
import { ownerDb } from "../../../test/db";
import { lastCode } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * The phone's own catalogue code against the real API over HTTP (build plan
 * 2.1): only the screens and the camera are missing.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const server = app.listen(0);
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

/** The owner of an approved shop, signed in on a phone. */
async function ownerPhone() {
  const shop = await shopWithOwner(app);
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
  // A phone new to the person returns the code texted to them.
  const asked = await session.signIn({
    password: "kofi1234",
    phone: shop.owner.phone,
  });
  if (asked !== null)
    await session.signIn({
      code: lastCode(shop.owner.phone),
      password: "kofi1234",
      phone: shop.owner.phone,
    });
  return { catalogue: createCatalogue(session), shop };
}

describe("a phone managing the catalogue", () => {
  it("adds a product from its form, changes it, pictures it and archives it", async () => {
    const { catalogue, shop } = await ownerPhone();
    const id = shop.businessId;

    const draft = emptyDraft();
    draft.name = "Milo 400g";
    const piece = draft.variants[0]?.units[0];
    if (piece) piece.price = "45.50";
    draft.variants[0]?.units.push({
      barcode: "",
      holds: "24",
      key: "carton",
      name: "carton",
      price: "1,050",
    });
    const read = readDraft(draft);
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    const product = await catalogue.save(id, read.body);
    expect(product.variants[0]?.units.map((unit) => unit.price)).toEqual([
      "4550",
      "105000",
    ]);

    const listed = await catalogue.products(id, { search: "milo" });
    expect(listed.products.map((row) => priceLine(row))).toEqual([
      "GHS 45.50 to GHS 1,050.00",
    ]);

    const changed = await catalogue.save(
      id,
      { ...read.body, name: "Milo" },
      product,
    );
    expect(changed).toMatchObject({ name: "Milo", version: 2 });
    // The form read before that change no longer saves over it.
    await expect(catalogue.save(id, read.body, product)).rejects.toMatchObject({
      code: "CONFLICT",
    });

    const photo = await sharp({
      create: {
        background: { b: 0, g: 0, r: 255 },
        channels: 3,
        height: 400,
        width: 400,
      },
    })
      .jpeg()
      .toBuffer();
    const pictured = await catalogue.setImage(
      id,
      product.id,
      new Blob([new Uint8Array(photo)], { type: "image/jpeg" }),
    );
    expect(pictured.imageUrl).toMatch(/\.webp$/);
    expect((await catalogue.removeImage(id, product.id)).imageUrl).toBeNull();

    expect((await catalogue.setArchived(id, product.id, true)).status).toBe(
      "ARCHIVED",
    );
    expect((await catalogue.products(id, {})).products).toEqual([]);
    expect(
      (await catalogue.products(id, { status: "ARCHIVED" })).products,
    ).toHaveLength(1);
    expect((await catalogue.product(id, product.id)).name).toBe("Milo");
    expect(await catalogue.categories(id)).toEqual([]);
  });
});
