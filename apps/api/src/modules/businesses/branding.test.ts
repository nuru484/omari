import type { BrandingView, MembershipView } from "@omari/core";
import request from "supertest";
import sharp from "sharp";
import { afterAll, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner } from "../../../test/shop";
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

it("lets the owner give the business its own look, which its people then see", async () => {
  const shop = await shopWithOwner(app);
  const manager = await shop.join("MANAGER");
  const path = `${shop.path}/branding`;
  const picture = await sharp({
    create: { background: "#f0a30a", channels: 4, height: 900, width: 1200 },
  })
    .jpeg()
    .toBuffer();
  const send = (who: typeof manager, bytes: Buffer) =>
    who.as
      .put(`${path}/logo`)
      .set("Content-Type", "application/octet-stream")
      .send(bytes);

  await manager.as
    .put(path, { contactPhone: null, tagline: "Not theirs" })
    .expect(403);
  await send(manager, picture).expect(403);
  await send(shop.owner, Buffer.from("not a picture")).expect(422);

  await shop.owner.as
    .put(path, { contactPhone: "0302123456", tagline: "Fresh every day" })
    .expect(200);
  const { logoUrl } = (await send(shop.owner, picture).expect(200))
    .body as BrandingView;
  const kept = await request(app)
    .get(`/v1${logoUrl ?? ""}`)
    .expect("Content-Type", "image/png")
    .expect(200);
  expect(await sharp(kept.body as Buffer).metadata()).toMatchObject({
    format: "png",
    width: 512,
  });

  const seen = async () =>
    (
      (await manager.as.get("/me/businesses").expect(200)).body as {
        businesses: MembershipView[];
      }
    ).businesses[0]?.brand;
  expect(await seen()).toEqual({
    contactPhone: "+233302123456",
    logoUrl,
    tagline: "Fresh every day",
  });
  await shop.owner.as.post(`${path}/logo/remove`).expect(200);
  expect((await seen())?.logoUrl).toBeNull();
});
