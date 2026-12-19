import type { BusinessStatus, MembershipView } from "@omari/core";

import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { TEST_TERMS } from "../../../test/legal";
import { signedUp, type TestPerson } from "../../../test/person";
import { shopWithOwner, stepUp } from "../../../test/shop";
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

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

const statusOf = async (businessId: string) =>
  (await opsDb.business.findUniqueOrThrow({ where: { id: businessId } }))
    .status;

const businessesOf = async (who: TestPerson) =>
  (
    (await who.as.get("/me/businesses").expect(200)).body as {
      businesses: MembershipView[];
    }
  ).businesses;

describe("closing a business", () => {
  it("closes it for good, with a fresh code: phones, offers and a waiting owner change all end", async () => {
    const shop = await shopWithOwner(app);
    const { owner, path } = shop;
    const manager = await shop.join("MANAGER");
    const registered = await owner.as
      .post(`${path}/devices`, { branchId: shop.branchId, name: "Counter" })
      .expect(201);
    const invitee = await signedUp(app);
    await owner.as
      .post(`${path}/invitations`, {
        allBranches: true,
        branchIds: [],
        name: "Esi",
        phone: invitee.phone,
        role: "CASHIER",
      })
      .expect(201);
    await stepUp(owner);
    await owner.as
      .post(`${path}/ownership-transfer`, {
        membershipId: manager.membershipId,
      })
      .expect(202);

    await owner.as.post(`${path}/close`).expect(204);

    expect(await statusOf(shop.businessId)).toBe("CLOSED");
    const { id: deviceId } = registered.body as { id: string };
    const rows = await opsDb.$transaction([
      opsDb.device.findFirstOrThrow({ where: { id: deviceId } }),
      opsDb.invitation.findFirstOrThrow({
        where: { businessId: shop.businessId },
      }),
      opsDb.ownershipTransfer.findFirstOrThrow({
        where: { businessId: shop.businessId },
      }),
    ]);
    expect(rows.map((row) => row.status)).toEqual([
      "REVOKED",
      "CANCELLED",
      "CANCELLED",
    ]);
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "business.closed", businessId: shop.businessId },
    });
    expect(audit).toMatchObject({
      actorId: owner.personId,
      after: { status: "CLOSED" },
      before: { status: "APPROVED" },
    });

    // Closed is where it stays: nobody works in it, and asking again changes nothing.
    expect(code(await owner.as.get(`${path}/staff`).expect(403))).toBe(
      "BUSINESS_NOT_APPROVED",
    );
    // Its phone has no registration left.
    expect(code(await owner.as.get("/sync/pull"))).toBe("DEVICE_REVOKED");
    await owner.as.post(`${path}/close`).expect(204);
    expect(
      await opsDb.auditEvent.count({
        where: { action: "business.closed", businessId: shop.businessId },
      }),
    ).toBe(1);
    expect((await businessesOf(owner))[0]).toMatchObject({ status: "CLOSED" });
  });

  it("is the owner's alone, and only with a fresh code", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const stranger = await shopWithOwner(app);
    const close = `${shop.path}/close`;

    expect(code(await shop.owner.as.post(close).expect(403))).toBe(
      "STEP_UP_REQUIRED",
    );
    await stepUp(manager);
    expect(code(await manager.as.post(close).expect(403))).toBe("FORBIDDEN");
    await stepUp(stranger.owner);
    expect(code(await stranger.owner.as.post(close).expect(404))).toBe(
      "NOT_FOUND",
    );
    expect(await statusOf(shop.businessId)).toBe("APPROVED");
  });

  it.each(["DRAFT", "SUBMITTED", "IN_REVIEW", "NEEDS_INFO"] as const)(
    "withdraws an application that is %s",
    async (status) => {
      const shop = await shopWithOwner(app, { status });
      await stepUp(shop.owner);
      await shop.owner.as.post(`${shop.path}/close`).expect(204);
      expect(await statusOf(shop.businessId)).toBe("CLOSED");
    },
  );

  it.each([
    ["SUSPENDED", 403, "BUSINESS_SUSPENDED"],
    ["REJECTED", 409, "CONFLICT"],
  ] as [BusinessStatus, number, string][])(
    "leaves a business that is %s as it is",
    async (status, http, refusal) => {
      const shop = await shopWithOwner(app, { status });
      await stepUp(shop.owner);
      expect(
        code(await shop.owner.as.post(`${shop.path}/close`).expect(http)),
      ).toBe(refusal);
      expect(await statusOf(shop.businessId)).toBe(status);
    },
  );

  it("lets the owner of a closed unverified business start another", async () => {
    const person = await signedUp(app);
    const details = {
      category: "RETAIL",
      name: "Adwoa Ventures",
      network: "MTN",
      termsVersion: TEST_TERMS,
    };
    const first = await person.as.post("/businesses", details).expect(201);
    const { businessId } = first.body as { businessId: string };
    await person.as.post("/businesses", details).expect(409);

    await stepUp(person);
    await person.as.post(`/businesses/${businessId}/close`).expect(204);

    await person.as.post("/businesses", details).expect(201);
  });
});
