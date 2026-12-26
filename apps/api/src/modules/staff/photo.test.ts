import { type MembershipView, newToken, type StaffView } from "@omari/core";
import { randomUUID } from "node:crypto";
import request from "supertest";
import sharp from "sharp";
import { afterAll, expect, it } from "vitest";

import { signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { shopWithOwner, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { putPublic } from "../../platform/storage";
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

const face = () =>
  sharp({
    create: { background: "#884422", channels: 3, height: 900, width: 900 },
  })
    .jpeg()
    .toBuffer();

it("lets an owner and a manager keep their own profile, and set those of the people they manage", async () => {
  const shop = await shopWithOwner(app);
  const manager = await shop.join("MANAGER");
  const cashier = await shop.join("CASHIER");
  const bytes = await face();
  const send = (who: TestMember, path: string) =>
    who.as
      .put(`${shop.path}${path}`)
      .set("Content-Type", "application/octet-stream")
      .send(bytes);
  const seen = async (who: TestMember) =>
    (
      (await who.as.get("/me/businesses").expect(200)).body as {
        businesses: MembershipView[];
      }
    ).businesses[0];

  // A seller's name and photo are how the business knows them.
  await cashier.as
    .put(`${shop.path}/my-name`, { name: "Someone Else" })
    .expect(403);
  await send(cashier, "/my-photo").expect(403);
  await cashier.as.post(`${shop.path}/my-photo/remove`).expect(403);

  await shop.owner.as
    .put(`${shop.path}/my-name`, {
      email: " Adwoa@Example.com ",
      name: "Adwoa Mensah",
    })
    .expect(204);
  await send(shop.owner, "/my-photo").expect(200);
  const mine = await seen(shop.owner);
  expect(mine).toMatchObject({
    myEmail: "adwoa@example.com",
    myName: "Adwoa Mensah",
  });
  await request(app)
    .get(`/v1${mine?.myPhotoUrl ?? ""}`)
    .expect("Content-Type", "image/webp")
    .expect(200);
  // A name sent alone, as an older phone does, leaves the email be.
  await shop.owner.as
    .put(`${shop.path}/my-name`, { name: "Adwoa" })
    .expect(204);
  expect((await seen(shop.owner))?.myEmail).toBe("adwoa@example.com");

  // The manager sets the cashier's; nobody sets the owner's but the owner.
  await send(manager, `/staff/${cashier.membershipId}/photo`).expect(200);
  await send(manager, `/staff/${shop.owner.membershipId}/photo`).expect(403);
  await send(cashier, `/staff/${manager.membershipId}/photo`).expect(403);
  expect((await seen(cashier))?.myPhotoUrl).toMatch(/^\/images\//);
  const { staff } = (await manager.as.get(`${shop.path}/staff`).expect(200))
    .body as { staff: StaffView[] };
  expect(staff.find(({ id }) => id === cashier.membershipId)?.photoUrl).toMatch(
    /^\/images\//,
  );

  const other = await shopWithOwner(app);
  await other.owner.as
    .put(`${shop.path}/staff/${cashier.membershipId}/photo`)
    .set("Content-Type", "application/octet-stream")
    .send(bytes)
    .expect(404);
  await manager.as
    .post(`${shop.path}/staff/${cashier.membershipId}/photo/remove`)
    .expect(200);
  expect((await seen(cashier))?.myPhotoUrl).toBeNull();
});

it("lets an operator set and take away their own photo", async () => {
  const operator = await signedInOperator(app);
  const photo = async () =>
    (
      (await operator.as.get("/auth/me").expect(200)).body as {
        operator: { photoUrl: null | string };
      }
    ).operator.photoUrl;
  await operator.as
    .put("/auth/photo")
    .set("Content-Type", "application/octet-stream")
    .send(await face())
    .expect(204);
  expect(await photo()).toMatch(/^\/images\//);
  await request(app)
    .get(`/v1${(await photo()) ?? ""}`)
    .expect("Content-Type", "image/webp")
    .expect(200);
  await operator.as.post("/auth/photo/remove").expect(204);
  expect(await photo()).toBeNull();
});

it("shows a picture kept under an id of an older kind", async () => {
  const folder = randomUUID();
  const key = `${folder}/${newToken()}.webp`;
  await putPublic(key, await face());
  await request(app).get(`/v1/images/${key}`).expect(200);
  await request(app).get("/v1/images/not-an-id/x.webp").expect(400);
});
