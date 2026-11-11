import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiError } from "../../../../mobile/src/lib/api";
import { signedInBankUser } from "../../../test/bank";
import { ownerDb } from "../../../test/db";
import { lastCode } from "../../../test/person";
import { approvedShop, phoneAt } from "../../../test/phones";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * The phone's own code for bank access against the real API over HTTP
 * (UI-SPEC 4.11 item 263): the owner authorises a bank from the phone with
 * a fresh code, sees it standing, and ends it. Only the screen is missing.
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

describe("an owner's phone and bank access", () => {
  it("authorises a bank after a fresh code, shows it standing, and ends it", async () => {
    const owner = await phoneAt(baseUrl);
    const { businessId } = await approvedShop(owner.personId);
    const officer = await signedInBankUser(app);
    const terms = {
      bankId: officer.bankId,
      days: 180,
      historyMonths: 6,
      scope: "SALES",
    } as const;

    const before = await owner.manage.bankAccess(businessId);
    expect(before.authorisations).toEqual([]);
    expect(before.banks).toContainEqual({
      id: officer.bankId,
      name: officer.bankName,
    });

    // Without a fresh code the API asks for one, by its code.
    const refused = await owner.manage
      .authoriseBank(businessId, terms)
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).code).toBe("STEP_UP_REQUIRED");

    await owner.manage.requestStepUp();
    await owner.manage.stepUp(lastCode(owner.number));
    await owner.manage.authoriseBank(businessId, terms);

    const [standing] = (await owner.manage.bankAccess(businessId))
      .authorisations;
    expect(standing).toMatchObject({
      bank: { id: officer.bankId, name: officer.bankName },
      historyMonths: 6,
      scope: "SALES",
      state: "ACTIVE",
    });
    await officer.as.get(`/businesses/${businessId}`).expect(200);

    await owner.manage.endBankAccess(businessId, standing?.id ?? "");
    expect(
      (await owner.manage.bankAccess(businessId)).authorisations[0]?.state,
    ).toBe("ENDED");
    await officer.as.get(`/businesses/${businessId}`).expect(403);
  });
});
