import type { PayView, SaleReceiptView } from "@omari/core";

import { describe, expect, it } from "vitest";

import { notFoundPage, payPage, receiptPage, troublePage } from "./pay-html";

const TOKEN = "0123456789abcdefghijkl";
const view = (
  state: PayView["state"],
  change: Partial<PayView> = {},
): PayView => ({
  amount: "9000",
  business: "Ama's Provisions",
  items: [{ count: "2000", lineTotal: "9000", name: "Milo 400g, piece" }],
  number: "K7-000123",
  receiptPath: null,
  saleTotal: "9000",
  state,
  ...change,
});
const dom = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const text = (html: string) => dom(html).body.textContent;

describe("the payment page", () => {
  it("names who is being paid, how much and for what, and posts a plain form", () => {
    const html = payPage(TOKEN, view("PAYABLE"));
    const page = dom(html);
    expect(page.querySelector("h1")?.textContent).toBe("Ama's Provisions");
    expect(text(html)).toContain("GHS 90.00");
    expect(text(html)).toContain("2 x Milo 400g, piece");
    const form = page.querySelector("form");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe(`/pay/${TOKEN}/submit`);
    expect(page.querySelector("label[for=msisdn]")?.textContent).toBe(
      "Your mobile money number",
    );
    expect(page.querySelector("#msisdn")?.getAttribute("name")).toBe("msisdn");
    expect(
      [...page.querySelectorAll("input[type=radio]")].map((radio) =>
        radio.getAttribute("value"),
      ),
    ).toEqual(["MTN", "TELECEL", "AT"]);
    expect(page.querySelector("button")?.textContent).toBe("Pay GHS 90.00");
    expect(text(html)).toMatch(/never ask for your MoMo PIN/);
    // Design 11.3: the notice for paying customers is one tap away.
    expect(page.querySelector('a[href="/privacy"]')?.textContent).toBe(
      "How Omari uses your number",
    );
  });

  it("carries no script at all, and never reloads by itself unless a payment is waiting", () => {
    for (const state of [
      "PAYABLE",
      "WAITING",
      "PAID",
      "FAILED",
      "EXPIRED",
    ] as const) {
      const html = payPage(TOKEN, view(state));
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/\son[a-z]+=/i);
      expect(html.includes('http-equiv="refresh"')).toBe(state === "WAITING");
    }
    expect(payPage(TOKEN, view("WAITING"))).toContain(
      `content="3;url=/pay/${TOKEN}"`,
    );
  });

  it("offers the customer's own choice to hear from the shop, never ticked for them", () => {
    const box = dom(payPage(TOKEN, view("PAYABLE"))).querySelector(
      "input[name=optIn]",
    );
    expect(box?.getAttribute("type")).toBe("checkbox");
    expect(box?.hasAttribute("checked")).toBe(false);
    expect(box?.parentElement?.textContent).toBe(
      "Send me offers from Ama's Provisions by SMS. You can stop at any time.",
    );
  });

  it("says what part is paid here when the rest was paid at the counter", () => {
    const html = payPage(
      TOKEN,
      view("PAYABLE", { amount: "5000", saleTotal: "9000" }),
    );
    expect(text(html)).toContain(
      "You pay GHS 50.00 here, of a sale of GHS 90.00.",
    );
    expect(dom(html).querySelector("button")?.textContent).toBe(
      "Pay GHS 50.00",
    );
    // An amount alone has nothing to list.
    expect(text(payPage(TOKEN, view("PAYABLE", { items: [] })))).not.toContain(
      "What you are buying",
    );
  });

  it("offers no second payment while one is being approved, and says where a missed prompt is", () => {
    const html = payPage(TOKEN, view("WAITING"));
    const page = dom(html);
    expect(page.querySelector("form")).toBeNull();
    expect(text(html)).toContain("Approve on your phone");
    expect(page.querySelector("a.link")?.getAttribute("href")).toBe(
      `/pay/${TOKEN}`,
    );
    expect(page.querySelector("summary")?.textContent).toBe(
      "No prompt on your phone?",
    );
    expect(text(html)).toContain("You are not charged unless you approve.");
  });

  it("says Paid in words, with the amount and the sale, and leads to the receipt", () => {
    const html = payPage(
      TOKEN,
      view("PAID", { receiptPath: "/r/abcdefghij0123456789ab" }),
    );
    const page = dom(html);
    expect(page.querySelector(".paid h2")?.textContent).toBe("Paid");
    expect(text(html)).toContain("GHS 90.00");
    expect(text(html)).toContain("K7-000123");
    expect(page.querySelector("form")).toBeNull();
    expect(page.querySelector("a.button")?.getAttribute("href")).toBe(
      "/r/abcdefghij0123456789ab",
    );
    expect(text(html)).not.toMatch(/MoMo PIN/);
  });

  it("explains a failed payment and a refused one, and lets the customer try again", () => {
    const failed = dom(payPage(TOKEN, view("FAILED")));
    expect(failed.querySelector("[role=alert]")?.textContent).toMatch(
      /did not go through/,
    );
    expect(failed.querySelector("form")).not.toBeNull();

    const limited = dom(
      payPage(TOKEN, view("PAYABLE"), "PAYMENT_RATE_LIMITED"),
    );
    expect(limited.querySelector("[role=alert]")?.textContent).toMatch(
      /Wait ten minutes/,
    );
    const bad = dom(payPage(TOKEN, view("PAYABLE"), "VALIDATION_FAILED"));
    expect(bad.querySelector("#msisdn")?.getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(bad.querySelector("#msisdn-error")?.textContent).toMatch(
      /Ghana mobile money number/,
    );
    expect(bad.querySelector("[role=alert]")).toBeNull();
  });

  it("says an expired sale took nothing, with no way to pay it", () => {
    const html = payPage(TOKEN, view("EXPIRED"));
    expect(text(html)).toContain("This sale has expired");
    expect(dom(html).querySelector("form")).toBeNull();
  });

  it("shows a shop's name and an item's name as text, whatever is in them", () => {
    const html = payPage(
      TOKEN,
      view("PAYABLE", {
        business: `<img src=x onerror=alert(1)> & "Sons"`,
        items: [
          {
            count: "1000",
            lineTotal: "9000",
            name: "</li><script>x()</script>",
          },
        ],
      }),
    );
    const page = dom(html);
    expect(page.querySelector("img")).toBeNull();
    expect(page.querySelector("script")).toBeNull();
    expect(page.querySelector("h1")?.textContent).toBe(
      `<img src=x onerror=alert(1)> & "Sons"`,
    );
    expect(text(html)).toContain("1 x </li><script>x()</script>");
  });
});

describe("the receipt", () => {
  const receipt: SaleReceiptView = {
    branch: "Makola Market Main Shop",
    business: "Ama's <b>Provisions</b>",
    lines: [{ count: "500", lineTotal: "25000", name: "Milo 400g, dozen" }],
    number: "K7-000123",
    occurredAt: "2026-11-09T14:05:00.000Z",
    tenders: [
      { amount: "20000", method: "QR", verified: true },
      { amount: "5000", method: "CASH", verified: false },
    ],
    total: "25000",
  };

  it("shows the shop, what was bought and how it was paid, with no script", () => {
    const html = receiptPage(receipt);
    const page = dom(html);
    expect(html).not.toMatch(/<script/i);
    expect(page.querySelector("b")).toBeNull();
    expect(page.querySelector("h1")?.textContent).toBe(
      "Ama's <b>Provisions</b>",
    );
    expect(text(html)).toContain("GHS 250.00");
    expect(text(html)).toContain("K7-000123, 9 Nov 2026, 14:05");
    expect(text(html)).toContain("0.5 x Milo 400g, dozen");
    expect(text(html)).toContain("Confirmed by the mobile money provider");
    expect(text(html)).toContain("Recorded by the shop");
  });

  it("says so when there was nothing to pay or nothing listed", () => {
    const html = receiptPage({
      ...receipt,
      lines: [],
      tenders: [],
      total: "0",
    });
    expect(text(html)).toContain("There was nothing to pay.");
    expect(text(html)).not.toContain("What you bought");
  });
});

describe("a link that opens nothing, and a page that cannot be read", () => {
  it("say what happened and what to do", () => {
    expect(text(notFoundPage("pay"))).toContain(
      "This payment link does not work",
    );
    expect(text(notFoundPage("receipt"))).toContain(
      "This receipt link does not work",
    );
    const trouble = dom(troublePage(`/pay/${TOKEN}`));
    expect(trouble.body.textContent).toContain("Nothing was charged");
    expect(trouble.querySelector("a.link")?.getAttribute("href")).toBe(
      `/pay/${TOKEN}`,
    );
  });
});
