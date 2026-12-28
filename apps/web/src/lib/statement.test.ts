import type { PublicStatement } from "@omari/core";

import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as typed } from "@/app/(pay)/s/route";
import { GET as check } from "@/app/(pay)/s/[number]/route";

import { statementPage } from "./pay-html";

const NUMBER = "7K4P92QXM3T0";
const checked: PublicStatement = {
  business: "Akosua's <Supermarket>",
  covers: null,
  from: "2026-12-01",
  issuedAt: "2026-12-28T09:30:00.000Z",
  number: NUMBER,
  summary: {
    credit: {
      given: "10000",
      owed: "6000",
      paidBack: "4000",
      returned: "0",
      writtenOff: "0",
    },
    expenses: { amount: "2000", count: 1 },
    failed: { amount: "3000", count: 1 },
    purchases: { amount: "40000", count: 2, paid: "15000", unpriced: 1 },
    received: {
      confirmed: { amount: "5000", count: 2 },
      recorded: { amount: "9000", count: 2 },
      ways: [
        { amount: "5000", count: 2, how: "Mobile money", verified: true },
        { amount: "9000", count: 2, how: "Cash", verified: false },
      ],
    },
    returns: { amount: "0", count: 0, moneyBack: "0" },
    sales: { amount: "20000", count: 3, onCredit: "10000", tax: "0" },
  },
  to: "2026-12-28",
  verified: true,
};
const answer = (status: number, body: unknown = {}) => {
  const fetched = vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  vi.stubGlobal("fetch", fetched);
  return fetched;
};
const text = (html: string) =>
  new DOMParser().parseFromString(html, "text/html").body.textContent;
const at = <K extends string>(key: K, value: string) => ({
  params: Promise.resolve({ [key]: value } as Record<K, string>),
});
const ask = (path: string) => new Request(`https://omari.test${path}`);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the page a lender checks a statement on", () => {
  it("keeps the provider's word and the shop's apart, with no total of the two", () => {
    const said = text(statementPage(checked));
    for (const words of [
      "Akosua's <Supermarket>",
      "7K4P-92QX-M3T0",
      "1 Dec 2026 to 28 Dec 2026",
      "Business checked by Omari",
      "Confirmed by mobile money2 recordsGHS 50.00",
      "Recorded by the shop2 recordsGHS 90.00",
    ])
      expect(said).toContain(words);
    expect(said).not.toContain("GHS 140.00");
    expect(text(statementPage({ ...checked, verified: false }))).toContain(
      "had not yet checked",
    );
  });

  it("takes a number however it is typed, and never asks about what is not one", async () => {
    const sent = typed(ask("/s?number=7k4p-92qx-m3to"));
    expect(sent.headers.get("Location")).toBe(`/s/${NUMBER}`);
    expect(await typed(ask("/s")).text()).toContain("Check a business");
    expect(typed(ask("/s?number=%3Cb%3E")).status).toBe(404);

    const fetched = answer(200, checked);
    expect((await check(ask("/s/x"), at("number", "../me"))).status).toBe(404);
    expect(fetched).not.toHaveBeenCalled();
    const found = await check(ask("/s/x"), at("number", NUMBER));
    expect(text(await found.text())).toContain("Akosua's");
    answer(404);
    expect((await check(ask("/s/x"), at("number", NUMBER))).status).toBe(404);
    answer(500);
    expect((await check(ask("/s/x"), at("number", NUMBER))).status).toBe(502);
  });
});
