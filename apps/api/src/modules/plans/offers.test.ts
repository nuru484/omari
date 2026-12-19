import type { SiteOffers } from "@omari/core";

import { newId } from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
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

describe("the plans a deployment starts with", () => {
  it("are three priced plans the console can change, the cheapest the one a new business starts on", async () => {
    const plans = await ownerDb.plan.findMany({
      orderBy: { position: "asc" },
      where: {
        id: {
          in: [1, 2, 3].map(
            (n) => `019a7000-0000-7000-8000-00000000000${String(n)}`,
          ),
        },
      },
    });

    expect(
      plans.map((plan) => [plan.name, plan.isDefault, plan.active]),
    ).toEqual([
      ["Starter", true, true],
      ["Professional", false, true],
      ["Business Plus", false, true],
    ]);
    // Starter's own figures are opened for the suite (test/migrate.ts).
    expect(
      plans
        .slice(1)
        .map((plan) => [
          Number(plan.price),
          plan.maxBranches,
          plan.maxStaff,
          plan.maxDevices,
        ]),
    ).toEqual([
      [24900, 1, 10, 3],
      [49900, 10, 40, 12],
    ]);
  });
});

describe("what the public site is told", () => {
  it("lists the plans on offer and the terms a new business starts on, and no plan that was withdrawn", async () => {
    const withdrawn = newId();
    await ownerDb.plan.create({
      data: { active: false, id: withdrawn, name: "Withdrawn", price: 5000n },
    });

    const answer = await request(app).get("/v1/plans/offers").expect(200);

    const offers = answer.body as SiteOffers;
    expect(offers).toMatchObject({
      trialDays: 14,
      unverifiedLimitGhs: 2000,
      verificationDays: 3,
    });
    expect(offers.plans.some((plan) => plan.isDefault)).toBe(true);
    expect(offers.plans.map((plan) => plan.id)).not.toContain(withdrawn);
    expect(typeof offers.plans[0]?.price).toBe("string");
    expect(Object.keys(offers.plans[0] ?? {})).not.toContain("businesses");
  });
});
