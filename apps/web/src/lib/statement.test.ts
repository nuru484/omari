import type { PublicStatement, StatementDocument } from "@omari/core";

import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as typed } from "@/app/(pay)/s/route";
import { GET as check } from "@/app/(pay)/s/[number]/route";
import { GET as paper } from "@/app/(pay)/statement/[token]/route";

import { statementPage } from "./pay-html";
import { statementPdf } from "./statement-pdf";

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
const line = {
  amount: "4500",
  at: "2026-12-27T14:05:00.000Z",
  day: "2026-12-27",
  how: "Mobile money",
  reference: "K7-000001",
  verified: true,
  what: "Milo 400g",
  who: "Ama Mensah",
};
const full: StatementDocument = {
  ...checked,
  brand: { contactPhone: "+233302123456", logoUrl: null, tagline: "Fresh" },
  checkUrl: `https://omari.test/s/${NUMBER}`,
  days: null,
  id: "1",
  issuedBy: "Akosua",
  lines: {
    credit: [line],
    expenses: [],
    failed: [line],
    purchases: [{ ...line, amount: null }],
    received: [line, { ...line, verified: false }],
    returns: [],
    sales: [line],
  },
  location: "Madina, Accra",
  tin: null,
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

describe("a statement as a PDF", () => {
  it("is drawn with every line, and runs on over numbered pages", async () => {
    const one = await PDFDocument.load(await statementPdf(full));
    expect(one.getTitle()).toBe(
      "Statement 7K4P-92QX-M3T0, Akosua's <Supermarket>",
    );
    const long = await PDFDocument.load(
      await statementPdf({
        ...full,
        lines: full.lines && {
          ...full.lines,
          sales: Array.from({ length: 120 }, () => ({
            ...line,
            what: "Something with a very long name; ".repeat(20),
            who: "W".repeat(120),
          })),
        },
      }),
    );
    expect(long.getPageCount()).toBeGreaterThan(one.getPageCount() + 4);
  });

  it("is drawn by the day, whatever is missing or strangely named", async () => {
    const file = await statementPdf(
      {
        ...full,
        brand: { contactPhone: null, logoUrl: null, tagline: null },
        business: "Ɔdɔ 市場",
        covers: "Osu, Madina",
        days: [
          {
            confirmed: "1",
            day: "2026-12-01",
            expenses: "99999999999",
            failed: "0",
            purchases: "0",
            recorded: "0",
            returns: "0",
            sales: "0",
          },
        ],
        lines: null,
        location: null,
        summary: { ...checked.summary, credit: null },
        verified: false,
      },
      new Uint8Array([1, 2, 3]),
    );
    expect((await PDFDocument.load(file)).getPageCount()).toBeGreaterThan(0);
  });

  it("says why when there is none to give", async () => {
    answer(200, full);
    const got = await paper(ask("/statement/a"), at("token", "a.b-c_d"));
    expect(got.headers.get("Content-Type")).toBe("application/pdf");
    expect(got.headers.get("Content-Disposition")).toContain(
      "statement-7K4P-92QX-M3T0.pdf",
    );
    answer(409);
    const changed = await paper(ask("/statement/a"), at("token", "a"));
    expect(changed.status).toBe(409);
    expect(text(await changed.text())).toContain("Make a new one");
    answer(404);
    expect((await paper(ask("/s"), at("token", "a"))).status).toBe(404);
    answer(500);
    expect((await paper(ask("/s"), at("token", "a"))).status).toBe(502);
    const fetched = answer(200);
    expect((await paper(ask("/s"), at("token", "../me"))).status).toBe(404);
    expect(fetched).not.toHaveBeenCalled();
  });
});
