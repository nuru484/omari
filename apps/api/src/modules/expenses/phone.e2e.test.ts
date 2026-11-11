import { newId } from "@omari/core";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedShop, phoneAt } from "../../../test/phones";
import { createApp } from "../../app";
import { opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * The phone's own calls for expenses against the real API over HTTP
 * (build plan 7.1, UI-SPEC item 229): only the screen is missing.
 */
const server = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
}).listen(0);
let baseUrl = "";

beforeAll(() => {
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  server.close();
  await opsDb.$disconnect();
});

describe("an owner's phone and the business's expenses", () => {
  it("records one for its branch, adds a photo of the receipt, lists the month, and deletes with a reason", async () => {
    const phone = await phoneAt(baseUrl);
    const { branchId, businessId } = await approvedShop(phone.personId);
    const today = new Date().toISOString().slice(0, 10);
    const from = `${today.slice(0, 8)}01`;

    const categories = await phone.manage.expenseCategories(businessId);
    const transport = categories.find((one) => one.name === "Transport");
    expect(transport).toBeDefined();
    const id = newId();
    const expense = {
      amount: "8550",
      branchId,
      categoryId: transport?.id ?? "",
      id,
      note: "Trotro from Makola",
      spentOn: today,
    };
    const made = await phone.manage.recordExpense(businessId, expense);
    expect(made).toMatchObject({ amount: "8550", hasPhoto: false, id });
    // Sent again by a phone that never heard the answer: one expense.
    await phone.manage.recordExpense(businessId, expense);
    expect(await phone.manage.expenses(businessId, from)).toMatchObject({
      count: 1,
      total: "8550",
    });

    const photo = await sharp({
      create: {
        background: { b: 40, g: 120, r: 200 },
        channels: 3,
        height: 600,
        width: 400,
      },
    })
      .jpeg()
      .toBuffer();
    expect(
      await phone.manage.setExpensePhoto(
        businessId,
        id,
        new Blob([new Uint8Array(photo)]),
      ),
    ).toMatchObject({ hasPhoto: true });

    expect(
      (await phone.manage.deleteExpense(businessId, id, "Entered twice"))
        .deleted,
    ).toMatchObject({ reason: "Entered twice" });
    expect(await phone.manage.expenses(businessId, from)).toMatchObject({
      count: 0,
      total: "0",
    });
  });
});
