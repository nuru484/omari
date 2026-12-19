import { newId } from "@omari/core";
import { randomInt, randomUUID } from "node:crypto";

import type { Api } from "../../mobile/src/lib/api";

import { createApi } from "../../mobile/src/lib/api";
import { createManage } from "../../mobile/src/lib/manage";
import { createOnboarding } from "../../mobile/src/lib/onboarding";
import { createSession } from "../../mobile/src/lib/session";
import { testDb } from "../../mobile/test/node-db";
import { freeMerchantCode } from "../src/dev/demo-shop";
import { opsDb } from "../src/platform/db";
import { freshPhone, lastCode } from "./person";

/*
 * The phones' own code against the real API over HTTP, for end-to-end
 * tests: a person signed up on a phone, with its session, its local store
 * and its clients.
 */

/** A phone someone has signed up on: its session, local store and clients. */
export async function phoneAt(baseUrl: string, invited?: string) {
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
  // A number someone was invited by is theirs; any other must be nobody's.
  if (invited) await session.sendCode(invited, "SIGN_UP");
  const number =
    invited ??
    (await freshPhone((phone) => session.sendCode(phone, "SIGN_UP")));
  await session.signUp({
    code: lastCode(number),
    password: "kofi1234",
    phone: number,
  });
  const api: Api = {
    request: (method, path, body) => session.request(method, path, body),
  };
  return {
    api,
    db: await testDb(),
    manage: createManage(session),
    number,
    onboarding: createOnboarding(session),
    personId: session.person()?.id ?? "",
  };
}

/** An approved business with one stocked product, owned by whoever holds this phone. */
export async function approvedShop(personId: string, onHand = 20_000n) {
  const businessId = newId();
  const branchId = newId();
  const productId = newId();
  const variantId = newId();
  await opsDb.$transaction([
    opsDb.business.create({
      data: {
        id: businessId,
        merchantCode: await freeMerchantCode(opsDb),
        name: "Adwoa's Provisions",
        status: "APPROVED",
        verificationDueAt: new Date(),
      },
    }),
    opsDb.branch.create({
      data: { businessId, id: branchId, name: "Main shop" },
    }),
    opsDb.membership.create({
      data: { businessId, id: newId(), name: "Adwoa", personId, role: "OWNER" },
    }),
    opsDb.product.create({
      data: { businessId, id: productId, name: "Milo 400g" },
    }),
    opsDb.variant.create({ data: { businessId, id: variantId, productId } }),
    // What the phone is sent a price from: a unit of one piece.
    opsDb.sellingUnit.create({
      data: {
        businessId,
        factor: 1000n,
        id: variantId,
        name: "piece",
        price: 4500n,
        variantId,
      },
    }),
    // Stock is on hand because a movement put it there (INV-4): the nightly
    // ledger check, which another test runs over this whole database, would
    // rightly flag a position that nothing explains.
    opsDb.stockMovement.create({
      data: {
        branchId,
        businessId,
        id: newId(),
        occurredAt: new Date(),
        quantity: onHand,
        sourceId: variantId,
        sourceLineId: variantId,
        sourceType: "opening",
        type: "OPENING",
        variantId,
      },
    }),
    opsDb.stockPosition.create({
      data: { branchId, businessId, onHand, variantId },
    }),
  ]);
  return { branchId, businessId, variantId };
}
