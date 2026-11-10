import type { AuditEntryView } from "@omari/core";

import { afterAll, describe, expect, it } from "vitest";

import { signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { signedUp } from "../../../test/person";
import {
  shopWithOwner,
  type TestMember,
  type TestShop,
} from "../../../test/shop";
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

interface Page {
  entries: AuditEntryView[];
  next: null | string;
}
const trail = async (who: TestMember, query = "") =>
  (await who.as.get(`${who.path}/audit${query}`).expect(200)).body as Page;

const addBranch = (shop: TestShop, name: string) =>
  shop.owner.as
    .post(`${shop.path}/branches`, { location: "Kaneshie", name })
    .expect(201);

const invite = async (shop: TestShop) => {
  const invitee = await signedUp(app);
  await shop.owner.as
    .post(`${shop.path}/invitations`, {
      allBranches: true,
      branchIds: [],
      name: "Esi",
      phone: invitee.phone,
      role: "CASHIER",
    })
    .expect(201);
};

describe("a business's own audit trail", () => {
  it("shows the owner what was done, newest first, naming staff as the business knows them", async () => {
    const shop = await shopWithOwner(app);
    await addBranch(shop, "Kaneshie shop");
    await invite(shop);

    const { entries, next } = await trail(shop.owner);

    expect(next).toBeNull();
    expect(entries.map((entry) => entry.action)).toEqual([
      "staff.invited",
      "branch.created",
    ]);
    expect(entries[1]).toMatchObject({
      actor: { kind: "STAFF", name: "Adwoa" },
      reason: null,
      resource: { type: "branch" },
    });
    expect(entries[1]?.after).toMatchObject({ name: "Kaneshie shop" });
    expect(Date.parse(entries[0]?.occurredAt ?? "")).not.toBeNaN();
  });

  it("shows that Omari read the business's record, without Omari's names, ids or reasons", async () => {
    const shop = await shopWithOwner(app);
    const operator = await signedInOperator(app);
    const reason = "Chargebacks are under investigation.";
    await operator.as
      .post(`/businesses/${shop.businessId}/record`, { reason })
      .expect(200);
    await operator.as
      .post(`/businesses/${shop.businessId}/suspend`, { reason })
      .expect(204);

    // A suspended business still reads its own trail.
    const page = await trail(shop.owner);

    expect(page.entries.map((entry) => entry.action)).toEqual([
      "business.suspended",
      "merchant.record_opened",
    ]);
    for (const entry of page.entries)
      expect(entry).toMatchObject({
        actor: { kind: "OMARI", name: null },
        reason: null,
      });
    expect(page.entries[0]).toMatchObject({
      after: { status: "SUSPENDED" },
      before: { status: "APPROVED" },
    });
    const sent = JSON.stringify(page);
    for (const secret of [operator.id, operator.email, reason])
      expect(sent).not.toContain(secret);
    expect(sent).not.toMatch(/"(ip|requestId|actorId)"/);
  });

  it("is the owner's alone", async () => {
    const shop = await shopWithOwner(app);
    await addBranch(shop, "Kaneshie shop");
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    const stranger = await shopWithOwner(app);
    const path = `${shop.path}/audit`;

    expect(code(await manager.as.get(path).expect(403))).toBe("FORBIDDEN");
    expect(code(await cashier.as.get(path).expect(403))).toBe("FORBIDDEN");
    expect(code(await stranger.owner.as.get(path).expect(404))).toBe(
      "NOT_FOUND",
    );
    // And a business reads only its own entries.
    expect((await trail(stranger.owner)).entries).toEqual([]);
  });

  it("narrows by what was done and by who did it", async () => {
    const shop = await shopWithOwner(app);
    await addBranch(shop, "Kaneshie shop");
    await invite(shop);
    const operator = await signedInOperator(app);
    await operator.as
      .post(`/businesses/${shop.businessId}/record`, {
        reason: "The owner asked us to check their staff list.",
      })
      .expect(200);
    const actions = async (query: string) =>
      (await trail(shop.owner, query)).entries.map((entry) => entry.action);

    expect(await actions("?action=staff.")).toEqual(["staff.invited"]);
    expect(await actions("?who=OMARI")).toEqual(["merchant.record_opened"]);
    expect(await actions("?who=STAFF")).toEqual([
      "staff.invited",
      "branch.created",
    ]);
    expect(await actions("?who=STAFF&action=branch.")).toEqual([
      "branch.created",
    ]);
    await shop.owner.as
      .get(`${shop.path}/audit?action=DROP%20TABLE`)
      .expect(400);
    await shop.owner.as.get(`${shop.path}/audit?who=EVERYONE`).expect(400);
  });

  it("comes fifty at a time, and the next page follows the last entry", async () => {
    const shop = await shopWithOwner(app);
    for (let n = 1; n <= 52; n++) await addBranch(shop, `Branch ${String(n)}`);

    const first = await trail(shop.owner);
    expect(first.entries).toHaveLength(50);
    expect(first.entries[0]?.after).toMatchObject({ name: "Branch 52" });
    expect(first.next).toBe(first.entries.at(-1)?.id);

    const second = await trail(shop.owner, `?after=${first.next ?? ""}`);
    expect(second.entries.map((entry) => entry.after)).toMatchObject([
      { name: "Branch 2" },
      { name: "Branch 1" },
    ]);
    expect(second.next).toBeNull();
  });
});
