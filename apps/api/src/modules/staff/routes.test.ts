import {
  type InvitationView,
  newId,
  pinMaterial,
  type StaffView,
} from "@omari/core";
import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import {
  caller,
  newPhone,
  signedUp,
  type TestPerson,
} from "../../../test/person";
import { shopWithOwner, stepUp, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { sentSms } from "../../platform/sms";
import { mountRoutes } from "../../routes";
import { confirmOwnershipTransfer } from "./index";
import { shortName } from "./invitations.usecase";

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

const REVIEWER = { operatorId: null };
const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

const invite = (phone: string, change: object = {}) => ({
  allBranches: true,
  branchIds: [],
  name: "Kofi Mensah",
  phone,
  role: "CASHIER",
  ...change,
});

/** A person who signed up with a chosen number, so an offer can reach them. */
async function invited(
  shop: { owner: TestMember; path: string },
  change: object = {},
): Promise<{ invitee: TestPerson; offer: InvitationView }> {
  const invitee = await signedUp(app);
  const sent = await shop.owner.as
    .post(`${shop.path}/invitations`, invite(invitee.phone, change))
    .expect(201);
  return { invitee, offer: sent.body as InvitationView };
}

const accept = (who: TestPerson, offer: InvitationView) =>
  who.as.post(`/me/invitations/${offer.businessId}/${offer.id}/accept`);

const staffOf = async (who: TestMember) =>
  (
    (await who.as.get(`${who.path}/staff`).expect(200)).body as {
      staff: StaffView[];
    }
  ).staff;

const roleOf = async (businessId: string, membershipId: string) =>
  (
    await opsDb.membership.findUniqueOrThrow({
      where: { businessId_id: { businessId, id: membershipId } },
    })
  ).role;

describe("inviting staff", () => {
  it("texts the offer, shows it to whoever signs in with that number, and makes them a member when they accept", async () => {
    const shop = await shopWithOwner(app);
    const { invitee, offer } = await invited(shop);

    expect(sentSms.at(-1)).toMatchObject({ to: invitee.phone });
    expect(sentSms.at(-1)?.text).toMatch(/invites you to work with them/);
    const mine = await invitee.as.get("/me/invitations").expect(200);
    expect(mine.body).toEqual({
      invitations: [
        {
          allBranches: true,
          branchIds: [],
          businessId: shop.businessId,
          businessName: "Adwoa's Provisions",
          expiresAt: offer.expiresAt,
          id: offer.id,
          name: "Kofi Mensah",
          phone: invitee.phone,
          role: "CASHIER",
        },
      ],
    });

    await accept(invitee, offer).expect(204);

    const joined = (await staffOf(shop.owner)).find(
      (member) => member.phone === invitee.phone,
    );
    expect(joined).toMatchObject({
      allBranches: true,
      hasPin: false,
      name: "Kofi Mensah",
      role: "CASHIER",
      status: "ACTIVE",
    });
    const businesses = await invitee.as.get("/me/businesses").expect(200);
    expect(businesses.body).toMatchObject({
      businesses: [{ businessId: shop.businessId, role: "CASHIER" }],
    });
    expect((await invitee.as.get("/me/invitations")).body).toEqual({
      invitations: [],
    });
  });

  it("uses an offer once, and only for the number it was made to", async () => {
    const shop = await shopWithOwner(app);
    const { invitee, offer } = await invited(shop);
    const stranger = await signedUp(app);

    expect(code(await accept(stranger, offer).expect(410))).toBe(
      "INVITATION_GONE",
    );
    expect((await stranger.as.get("/me/invitations")).body).toEqual({
      invitations: [],
    });
    const answers = await Promise.all([
      accept(invitee, offer),
      accept(invitee, offer),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 410]);
    expect(
      await opsDb.membership.count({
        where: { businessId: shop.businessId, personId: invitee.personId },
      }),
    ).toBe(1);
  });

  it("closes an offer that expired or was cancelled", async () => {
    const shop = await shopWithOwner(app);
    const expired = await invited(shop);
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`UPDATE invitation SET expires_at = now() - interval '1 second' WHERE id = ${expired.offer.id}::uuid`;
    });
    const cancelled = await invited(shop);
    await shop.owner.as
      .post(`${shop.path}/invitations/${cancelled.offer.id}/cancel`)
      .expect(204);

    await accept(expired.invitee, expired.offer).expect(410);
    await accept(cancelled.invitee, cancelled.offer).expect(410);
    expect(
      (await shop.owner.as.get(`${shop.path}/invitations`).expect(200)).body,
    ).toEqual({ invitations: [] });
  });

  it("limits a member to the branches named, and refuses a branch that is closed or not the business's", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      await shop.owner.as
        .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Second" })
        .expect(201)
    ).body as { id: string };
    const { invitee, offer } = await invited(shop, {
      allBranches: false,
      branchIds: [second.id],
    });
    await accept(invitee, offer).expect(204);

    const branches = await invitee.as.get(`${shop.path}/branches`).expect(200);

    expect(
      (branches.body as { branches: { id: string }[] }).branches.map(
        (branch) => branch.id,
      ),
    ).toEqual([second.id]);
    const other = await shopWithOwner(app);
    await shop.owner.as
      .post(
        `${shop.path}/invitations`,
        invite(newPhone(), { allBranches: false, branchIds: [other.branchId] }),
      )
      .expect(400);
    await shop.owner.as
      .post(
        `${shop.path}/invitations`,
        invite(newPhone(), { allBranches: false, branchIds: [] }),
      )
      .expect(400);
  });

  it("holds each role to whom it may invite", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    const limited = await shop.join("MANAGER", { branchIds: [shop.branchId] });
    const at = `${shop.path}/invitations`;

    await manager.as.post(at, invite(newPhone())).expect(201);
    await manager.as
      .post(at, invite(newPhone(), { role: "STOCK_KEEPER" }))
      .expect(201);
    expect(
      code(await manager.as.post(at, invite(newPhone(), { role: "MANAGER" }))),
    ).toBe("FORBIDDEN");
    expect(code(await cashier.as.post(at, invite(newPhone())))).toBe(
      "FORBIDDEN",
    );
    // Nobody is made an Owner by invitation.
    await shop.owner.as
      .post(at, invite(newPhone(), { role: "OWNER" }))
      .expect(400);
    // A manager of one branch cannot hand out all of them.
    expect(code(await limited.as.post(at, invite(newPhone())))).toBe(
      "FORBIDDEN",
    );
    await limited.as
      .post(
        at,
        invite(newPhone(), { allBranches: false, branchIds: [shop.branchId] }),
      )
      .expect(201);
  });

  it("refuses a second open offer to a number, and an offer to someone already here", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const phone = newPhone();
    await shop.owner.as
      .post(`${shop.path}/invitations`, invite(phone))
      .expect(201);

    expect(
      code(
        await shop.owner.as
          .post(`${shop.path}/invitations`, invite(phone))
          .expect(409),
      ),
    ).toBe("ALREADY_INVITED");
    expect(
      code(
        await shop.owner.as
          .post(`${shop.path}/invitations`, invite(cashier.phone))
          .expect(409),
      ),
    ).toBe("ALREADY_MEMBER");
  });

  it("cuts a long business name between words for the text message", () => {
    expect(shortName("Adwoa's Provisions")).toBe("Adwoa's Provisions");
    expect(
      shortName(
        "Adwoa and Daughters Provisions and General Merchandise Enterprise, Makola",
      ),
    ).toBe("Adwoa and Daughters Provisions and");
    expect(shortName("Kofi & Sons Electricals, Kaneshie Market Road")).toBe(
      "Kofi & Sons Electricals, Kaneshie Market",
    );
    expect(shortName("A".repeat(60))).toBe("A".repeat(40));
  });
});

describe("a Manager of some branches", () => {
  it("sees and takes back only the offers for those branches", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      await shop.owner.as
        .post(`${shop.path}/branches`, { location: "Kumasi", name: "Second" })
        .expect(201)
    ).body as { id: string };
    const here = await invited(shop, {
      allBranches: false,
      branchIds: [second.id],
    });
    const elsewhere = await invited(shop, {
      allBranches: false,
      branchIds: [shop.branchId],
    });
    const everywhere = await invited(shop);
    const manager = await shop.join("MANAGER", { branchIds: [second.id] });

    const seen = await manager.as.get(`${shop.path}/invitations`).expect(200);
    expect(
      (seen.body as { invitations: { id: string }[] }).invitations.map(
        ({ id }) => id,
      ),
    ).toEqual([here.offer.id]);
    for (const { offer } of [elsewhere, everywhere])
      await manager.as
        .post(`${shop.path}/invitations/${offer.id}/cancel`)
        .expect(404);
    await manager.as
      .post(`${shop.path}/invitations/${here.offer.id}/cancel`)
      .expect(204);
  });

  it("given the branches to manage, changes and closes only their own", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      await shop.owner.as
        .post(`${shop.path}/branches`, { location: "Kumasi", name: "Second" })
        .expect(201)
    ).body as { id: string };
    const manager = await shop.join("MANAGER", { branchIds: [second.id] });
    await opsDb.membership.update({
      data: { permissions: ["business.view", "branch.manage"] },
      where: {
        businessId_id: {
          businessId: shop.businessId,
          id: manager.membershipId,
        },
      },
    });

    const change = { location: "Tamale", name: "Renamed" };
    const other = `${shop.path}/branches/${shop.branchId}`;
    await manager.as.put(other, change).expect(403);
    await manager.as.post(`${other}/close`).expect(403);
    await manager.as
      .put(`${shop.path}/branches/${second.id}`, change)
      .expect(200);
  });
});

describe("changing staff", () => {
  const change = (role: string, extra: object = {}) => ({
    allBranches: true,
    branchIds: [],
    name: "Ama Owusu",
    role,
    ...extra,
  });

  it("renames a member and narrows them to a branch, with an audit entry of before and after", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");

    const changed = await shop.owner.as
      .put(
        `${shop.path}/staff/${cashier.membershipId}`,
        change("STOCK_KEEPER", {
          allBranches: false,
          branchIds: [shop.branchId],
        }),
      )
      .expect(200);

    expect(changed.body).toMatchObject({
      allBranches: false,
      branchIds: [shop.branchId],
      name: "Ama Owusu",
      role: "STOCK_KEEPER",
    });
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "staff.changed", resourceId: cashier.membershipId },
    });
    expect(audit).toMatchObject({
      after: { role: "STOCK_KEEPER" },
      before: { allBranches: true, role: "CASHIER" },
    });
  });

  it("makes someone a Manager only after a fresh code", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const promote = () =>
      shop.owner.as.put(
        `${shop.path}/staff/${cashier.membershipId}`,
        change("MANAGER"),
      );

    expect(code(await promote().expect(403))).toBe("STEP_UP_REQUIRED");
    expect(await roleOf(shop.businessId, cashier.membershipId)).toBe("CASHIER");

    await stepUp(shop.owner);

    await promote().expect(200);
    expect(await roleOf(shop.businessId, cashier.membershipId)).toBe("MANAGER");
  });

  it("lets nobody change the Owner, a Manager change a Manager, or anyone change themselves", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const other = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    const put = (who: TestMember, target: string, role = "CASHIER") =>
      who.as.put(`${shop.path}/staff/${target}`, change(role));

    expect(code(await put(manager, shop.owner.membershipId))).toBe("FORBIDDEN");
    expect(code(await put(manager, other.membershipId))).toBe("FORBIDDEN");
    expect(code(await put(manager, manager.membershipId))).toBe("FORBIDDEN");
    expect(code(await put(shop.owner, shop.owner.membershipId))).toBe(
      "FORBIDDEN",
    );
    expect(code(await put(cashier, cashier.membershipId))).toBe("FORBIDDEN");
    // A Manager changes a Cashier, but cannot make them a Manager.
    await put(manager, cashier.membershipId, "STOCK_KEEPER").expect(200);
    expect(code(await put(manager, cashier.membershipId, "MANAGER"))).toBe(
      "FORBIDDEN",
    );
    await put(shop.owner, cashier.membershipId, "OWNER").expect(400);
  });

  it("keeps a Manager of some branches to the people who work only within them", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      (
        await shop.owner.as
          .post(`${shop.path}/branches`, {
            location: "Kaneshie",
            name: "Second",
          })
          .expect(201)
      ).body as { id: string }
    ).id;
    const manager = await shop.join("MANAGER", { branchIds: [second] });
    const mine = await shop.join("CASHIER", { branchIds: [second] });
    const everywhere = await shop.join("CASHIER");
    const elsewhere = await shop.join("CASHIER", {
      branchIds: [shop.branchId],
    });
    const both = await shop.join("CASHIER", {
      branchIds: [shop.branchId, second],
    });
    await everywhere.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);
    const at = (who: TestMember) => `${shop.path}/staff/${who.membershipId}`;
    const narrowed = {
      allBranches: false,
      branchIds: [second],
      name: "Changed",
      role: "STOCK_KEEPER",
    };

    // Themselves and the one colleague who works only in their branch.
    expect((await staffOf(manager)).map((member) => member.id)).toEqual([
      manager.membershipId,
      mine.membershipId,
    ]);
    for (const outsider of [everywhere, elsewhere, both]) {
      expect(code(await manager.as.put(at(outsider), narrowed))).toBe(
        "FORBIDDEN",
      );
      expect(
        code(
          await manager.as.put(`${at(outsider)}/standing`, {
            status: "REMOVED",
          }),
        ),
      ).toBe("FORBIDDEN");
      expect(code(await manager.as.post(`${at(outsider)}/pin-reset`))).toBe(
        "FORBIDDEN",
      );
    }
    await manager.as.put(at(mine), narrowed).expect(200);
    await manager.as.post(`${at(mine)}/pin-reset`).expect(204);
    expect(await roleOf(shop.businessId, everywhere.membershipId)).toBe(
      "CASHIER",
    );
    expect(
      (
        await opsDb.membership.findUniqueOrThrow({
          where: {
            businessId_id: {
              businessId: shop.businessId,
              id: everywhere.membershipId,
            },
          },
        })
      ).pinVerifier,
    ).not.toBeNull();
  });

  it("stops a suspended member at their next request, and lets them back when reinstated", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const standing = (status: string) =>
      shop.owner.as.put(`${shop.path}/staff/${cashier.membershipId}/standing`, {
        status,
      });
    await cashier.as.get(`${shop.path}/branches`).expect(200);

    await standing("SUSPENDED").expect(204);

    expect(
      code(await cashier.as.get(`${shop.path}/branches`).expect(403)),
    ).toBe("FORBIDDEN");
    await standing("ACTIVE").expect(204);
    await cashier.as.get(`${shop.path}/branches`).expect(200);
  });

  it("removes a member: they are told the business does not exist, their row stays, and they rejoin on it", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    await cashier.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);

    await shop.owner.as
      .put(`${shop.path}/staff/${cashier.membershipId}/standing`, {
        status: "REMOVED",
      })
      .expect(204);

    await cashier.as.get(`${shop.path}/branches`).expect(404);
    expect(
      (await staffOf(shop.owner)).some(
        (member) => member.id === cashier.membershipId,
      ),
    ).toBe(false);
    const row = await opsDb.membership.findUniqueOrThrow({
      where: {
        businessId_id: {
          businessId: shop.businessId,
          id: cashier.membershipId,
        },
      },
    });
    expect(row).toMatchObject({ pinVerifier: null, status: "REMOVED" });

    const sent = await shop.owner.as
      .post(
        `${shop.path}/invitations`,
        invite(cashier.phone, { role: "STOCK_KEEPER" }),
      )
      .expect(201);
    await accept(cashier, sent.body as InvitationView).expect(204);

    expect(await roleOf(shop.businessId, cashier.membershipId)).toBe(
      "STOCK_KEEPER",
    );
    await cashier.as.get(`${shop.path}/branches`).expect(200);
  });

  it("refuses to suspend or remove the Owner or oneself", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const at = (id: string) => `${shop.path}/staff/${id}/standing`;

    await manager.as
      .put(at(shop.owner.membershipId), { status: "REMOVED" })
      .expect(403);
    await manager.as
      .put(at(manager.membershipId), { status: "SUSPENDED" })
      .expect(403);
    await shop.owner.as
      .put(at(shop.owner.membershipId), { status: "REMOVED" })
      .expect(403);
    expect(await roleOf(shop.businessId, shop.owner.membershipId)).toBe(
      "OWNER",
    );
  });
});

describe("a member's own name", () => {
  it("is an owner's or a manager's to change in their own business, and a seller's is not theirs", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    await manager.as
      .put(`${shop.path}/my-name`, { name: " Kofi Mensah " })
      .expect(204);
    // How a seller is named is how the business knows them.
    await cashier.as
      .put(`${shop.path}/my-name`, { name: "Someone Else" })
      .expect(403);

    const named = async (who: typeof cashier) =>
      (
        (await who.as.get("/me/businesses").expect(200)).body as {
          businesses: { myName: null | string }[];
        }
      ).businesses[0]?.myName;
    expect(await named(manager)).toBe("Kofi Mensah");
    expect(await named(cashier)).toBe("cashier");
    expect(await named(shop.owner)).toBe("Adwoa");

    await manager.as.put(`${shop.path}/my-name`, { name: "K" }).expect(400);
    const stranger = (await shopWithOwner(app)).owner;
    await stranger.as
      .put(`${shop.path}/my-name`, { name: "Someone" })
      .expect(404);
  });
});

describe("the staff PIN", () => {
  it("keeps a salt and SHA-256 of salt and PIN, never the PIN", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");

    await cashier.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);

    const row = await opsDb.membership.findUniqueOrThrow({
      where: {
        businessId_id: {
          businessId: shop.businessId,
          id: cashier.membershipId,
        },
      },
    });
    expect(row.pinSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(row.pinVerifier).toBe(
      createHash("sha256")
        .update(pinMaterial(row.pinSalt ?? "", "482915"))
        .digest("hex"),
    );
    expect(JSON.stringify(row)).not.toContain("482915");
    expect(
      JSON.stringify(
        await opsDb.auditEvent.findMany({
          where: { businessId: shop.businessId },
        }),
      ),
    ).not.toContain("482915");
    expect(
      (await staffOf(shop.owner)).find(
        (member) => member.id === cashier.membershipId,
      )?.hasPin,
    ).toBe(true);
  });

  it("replaces a PIN only after a fresh code, so a colleague holding the phone cannot", async () => {
    const shop = await shopWithOwner(app);
    const verifier = async () =>
      (
        await opsDb.membership.findUniqueOrThrow({
          where: {
            businessId_id: {
              businessId: shop.businessId,
              id: shop.owner.membershipId,
            },
          },
        })
      ).pinVerifier;
    // The first PIN is free to choose.
    await shop.owner.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);
    const first = await verifier();

    const refused = await shop.owner.as
      .put(`${shop.path}/pin`, { pin: "719203" })
      .expect(403);

    expect(code(refused)).toBe("STEP_UP_REQUIRED");
    expect(await verifier()).toBe(first);

    await stepUp(shop.owner);
    await shop.owner.as.put(`${shop.path}/pin`, { pin: "719203" }).expect(204);
    expect(await verifier()).not.toBe(first);
  });

  it("is free to choose again after a manager reset it", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    await cashier.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);
    await shop.owner.as
      .post(`${shop.path}/staff/${cashier.membershipId}/pin-reset`)
      .expect(204);

    await cashier.as.put(`${shop.path}/pin`, { pin: "719203" }).expect(204);
  });

  it.each(["111111", "123456", "12345", "abcdef"])(
    "refuses the PIN %s",
    async (pin) => {
      const shop = await shopWithOwner(app);
      await shop.owner.as.put(`${shop.path}/pin`, { pin }).expect(400);
    },
  );

  it("is cleared by whoever manages the member, and by nobody else", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    await cashier.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);
    await manager.as.put(`${shop.path}/pin`, { pin: "719203" }).expect(204);
    const reset = (who: TestMember, target: TestMember) =>
      who.as.post(`${shop.path}/staff/${target.membershipId}/pin-reset`);

    await reset(cashier, cashier).expect(403);
    await reset(manager, manager).expect(403);
    await reset(manager, cashier).expect(204);
    await reset(shop.owner, manager).expect(204);

    const staff = await staffOf(shop.owner);
    expect(staff.filter((member) => member.hasPin)).toEqual([]);
  });
});

describe("ownership transfer", () => {
  const request = (who: TestMember, membershipId: string) =>
    who.as.post(`${who.path}/ownership-transfer`, { membershipId });
  const owners = (businessId: string) =>
    opsDb.membership.findMany({
      select: { id: true },
      where: { businessId, role: "OWNER" },
    });

  it("needs a fresh code, changes nothing until an operator confirms, then swaps the two roles at once", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");

    expect(
      code(await request(shop.owner, manager.membershipId).expect(403)),
    ).toBe("STEP_UP_REQUIRED");
    await stepUp(shop.owner);
    await request(shop.owner, manager.membershipId).expect(202);
    await request(shop.owner, manager.membershipId).expect(409);
    expect(await owners(shop.businessId)).toEqual([
      { id: shop.owner.membershipId },
    ]);

    await confirmOwnershipTransfer(REVIEWER, shop.businessId);

    expect(await owners(shop.businessId)).toEqual([
      { id: manager.membershipId },
    ]);
    expect(await roleOf(shop.businessId, shop.owner.membershipId)).toBe(
      "MANAGER",
    );
    // The new owner holds the owner's permissions; the old one has lost them.
    await manager.as
      .post(`${shop.path}/branches`, { location: "Tema", name: "Tema" })
      .expect(201);
    await shop.owner.as
      .post(`${shop.path}/branches`, { location: "Kasoa", name: "Kasoa" })
      .expect(403);
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "ownership.transferred", businessId: shop.businessId },
    });
    expect(audit).toMatchObject({
      actorType: "OPERATOR",
      after: { owner: manager.membershipId },
      before: { owner: shop.owner.membershipId },
    });
  });

  it("is refused to anyone but the Owner, and for oneself or a stranger", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    await stepUp(manager);
    await stepUp(shop.owner);

    await request(manager, cashier.membershipId).expect(403);
    await request(shop.owner, shop.owner.membershipId).expect(400);
    await request(shop.owner, newId()).expect(404);
  });

  it("can be cancelled, and then there is nothing to confirm", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    await stepUp(shop.owner);
    await request(shop.owner, manager.membershipId).expect(202);

    await shop.owner.as
      .post(`${shop.path}/ownership-transfer/cancel`)
      .expect(204);

    await expect(
      confirmOwnershipTransfer(REVIEWER, shop.businessId),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await owners(shop.businessId)).toEqual([
      { id: shop.owner.membershipId },
    ]);
  });

  it("leaves the owner in place when the chosen member has since been suspended", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    await stepUp(shop.owner);
    await request(shop.owner, manager.membershipId).expect(202);
    await shop.owner.as
      .put(`${shop.path}/staff/${manager.membershipId}/standing`, {
        status: "SUSPENDED",
      })
      .expect(204);

    await expect(
      confirmOwnershipTransfer(REVIEWER, shop.businessId),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    expect(await owners(shop.businessId)).toEqual([
      { id: shop.owner.membershipId },
    ]);
    // The refused confirmation changed nothing, so the request is still open.
    expect(
      await opsDb.ownershipTransfer.count({
        where: { businessId: shop.businessId, status: "PENDING" },
      }),
    ).toBe(1);
  });

  it("never lets the database hold two owners", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");

    await expect(
      opsDb.membership.update({
        data: { role: "OWNER" },
        where: {
          businessId_id: {
            businessId: shop.businessId,
            id: manager.membershipId,
          },
        },
      }),
    ).rejects.toThrow();
  });
});

describe("INVARIANT: staff routes reach only one's own business", () => {
  it("answers not found to another business's owner on every route, and changes nothing", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const other = (await shopWithOwner(app)).owner;
    const path = shop.path;
    const member = `${path}/staff/${cashier.membershipId}`;

    await other.as.get(`${path}/staff`).expect(404);
    await other.as.get(`${path}/invitations`).expect(404);
    await other.as.post(`${path}/invitations`, invite(newPhone())).expect(404);
    await other.as
      .put(member, {
        allBranches: true,
        branchIds: [],
        name: "Taken over",
        role: "STOCK_KEEPER",
      })
      .expect(404);
    await other.as.put(`${member}/standing`, { status: "REMOVED" }).expect(404);
    await other.as.post(`${member}/pin-reset`).expect(404);
    await other.as.put(`${path}/pin`, { pin: "482915" }).expect(404);
    await other.as
      .post(`${path}/ownership-transfer`, {
        membershipId: cashier.membershipId,
      })
      .expect(404);

    expect(await roleOf(shop.businessId, cashier.membershipId)).toBe("CASHIER");
  });

  it("lets a new business work before it is verified, until its details are overdue", async () => {
    const fresh = await shopWithOwner(app, { status: "DRAFT" });
    const overdue = await shopWithOwner(app, {
      status: "DRAFT",
      verificationDueAt: new Date(Date.now() - 1000),
    });

    await fresh.owner.as
      .post(`${fresh.path}/invitations`, invite(newPhone()))
      .expect(201);
    // Overdue, it reads its records and changes nothing.
    await overdue.owner.as.get(`${overdue.path}/staff`).expect(200);
    expect(
      code(
        await overdue.owner.as
          .post(`${overdue.path}/invitations`, invite(newPhone()))
          .expect(403),
      ),
    ).toBe("VERIFICATION_DUE");
  });

  it("refuses a closed business, and someone not signed in", async () => {
    const draft = await shopWithOwner(app, { status: "CLOSED" });

    expect(
      code(await draft.owner.as.get(`${draft.path}/staff`).expect(403)),
    ).toBe("BUSINESS_NOT_APPROVED");
    await caller(app).get(`${draft.path}/staff`).expect(401);
    await caller(app).get("/me/invitations").expect(401);
  });

  it("lets a suspended business read its staff and change nothing", async () => {
    const shop = await shopWithOwner(app, { status: "SUSPENDED" });

    await shop.owner.as.get(`${shop.path}/staff`).expect(200);
    expect(
      code(
        await shop.owner.as
          .post(`${shop.path}/invitations`, invite(newPhone()))
          .expect(403),
      ),
    ).toBe("BUSINESS_SUSPENDED");
  });
});
