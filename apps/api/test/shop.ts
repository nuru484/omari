import type { BusinessStatus, MemberRole } from "@omari/core";
import type { Express } from "express";

import { newId } from "@omari/core";

import { freeMerchantCode } from "../src/dev/demo-shop";
import { opsDb } from "../src/platform/db";
import { ownerDb } from "./db";
import { lastCode, signedUp, type TestPerson } from "./person";

export interface TestMember extends TestPerson {
  membershipId: string;
  /** The business's own path, for its routes. */
  path: string;
}

export interface TestShop {
  branchId: string;
  businessId: string;
  /** Adds a signed-up person to the business with a role, as omari_ops. */
  join: (
    role: Exclude<MemberRole, "OWNER">,
    scope?: { branchIds: string[] },
  ) => Promise<TestMember>;
  owner: TestMember;
  path: string;
}

/**
 * An approved business with a real, signed-up owner and one branch. The
 * business is written straight in as approved: applying is tested on its
 * own, and would cost every other test four uploads and a wallet code.
 */
export async function shopWithOwner(
  app: Express,
  options: { status?: BusinessStatus; verificationDueAt?: Date } = {},
): Promise<TestShop> {
  const person = await signedUp(app);
  const businessId = newId();
  const branchId = newId();
  const membershipId = newId();
  const path = `/businesses/${businessId}`;
  const code = await freeMerchantCode(opsDb);
  await opsDb.$transaction([
    opsDb.business.create({
      data: {
        id: businessId,
        merchantCode: code,
        name: "Adwoa's Provisions",
        status: options.status ?? "APPROVED",
        verificationDueAt:
          options.verificationDueAt ?? new Date(Date.now() + 3 * 86_400_000),
      },
    }),
    opsDb.branch.create({
      data: { businessId, id: branchId, name: "Main shop" },
    }),
    opsDb.membership.create({
      data: {
        businessId,
        id: membershipId,
        name: "Adwoa",
        personId: person.personId,
        role: "OWNER",
      },
    }),
  ]);
  return {
    branchId,
    businessId,
    join: async (role, scope) => {
      const joiner = await signedUp(app);
      const id = newId();
      await opsDb.membership.create({
        data: {
          allBranches: scope === undefined,
          businessId,
          id,
          name: role.toLowerCase(),
          personId: joiner.personId,
          role,
        },
      });
      // As the schema owner, inside the business: row-level security binds it too.
      if (scope)
        await ownerDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
          await tx.membershipBranch.createMany({
            data: scope.branchIds.map((branchId) => ({
              branchId,
              businessId,
              membershipId: id,
            })),
          });
        });
      return { ...joiner, membershipId: id, path };
    },
    owner: { ...person, membershipId, path },
    path,
  };
}

/** Confirms a fresh code for this person's session, as a sensitive action demands. */
export async function stepUp(who: TestPerson): Promise<void> {
  // The sign-up code was sent a moment ago; let the resend timer pass.
  await ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${who.phone}`;
  await who.as.post("/auth/step-up").expect(202);
  await who.as
    .post("/auth/step-up/verify", { code: lastCode(who.phone) })
    .expect(204);
}

/**
 * Puts a business on a plan of its own, made for the test. The default
 * plan is shared by every test, so a test never changes it.
 */
export async function onPlan(
  businessId: string,
  plan: {
    feeBasisPoints?: number;
    maxBranches?: null | number;
    maxDevices?: null | number;
    maxStaff?: null | number;
    smsAllowance?: number;
  } = {},
): Promise<string> {
  const id = newId();
  await opsDb.plan.create({
    data: { id, name: `Plan ${id.slice(-6)}`, price: 5000n, ...plan },
  });
  await opsDb.subscription.upsert({
    create: { businessId, planId: id },
    update: { planId: id },
    where: { businessId },
  });
  return id;
}
