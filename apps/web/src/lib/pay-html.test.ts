import type { PayView, SaleReceiptView, ShopPayView } from "@omari/core";

import { describe, expect, it, vi } from "vitest";

import {
  notFoundPage,
  payPage,
  receiptPage,
  shopPage,
  shopPayPage,
  stopPage,
  troublePage,
} from "./pay-html";

const TOKEN = "0123456789abcdefghijkl";
const view = (
  state: PayView["state"],
  change: Partial<PayView> = {},
): PayView => ({
  amount: "9000",
  business: "Ama's Provisions",
  logoUrl: null,
  items: [{ count: "2000", lineTotal: "9000", name: "Milo 400g, piece" }],
  number: "K7-000123",
  paused: false,
  purpose: "SALE",
  receiptPath: null,
  saleTotal: "9000",
  state,
  ...change,
});
const dom = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const text = (html: string) => dom(html).body.textContent;

describe("what keeps scripts off the payment pages", () => {
  const shop: ShopPayView = {
    branch: "Main shop",
    business: "Ama's Provisions",
    hasItems: false,
    logoUrl: null,
    maxAmount: "200000",
    minAmount: "100",
    paused: false,
  };

  it("carries a field nobody can see or reach on every form", () => {
    for (const html of [
      payPage(TOKEN, view("PAYABLE")),
      shopPayPage(TOKEN, shop, { amount: "500", basket: null }),
      stopPage(TOKEN, { business: "Ama", canUndo: false, state: "GRANTED" }),
    ]) {
      const trap = dom(html).querySelector<HTMLInputElement>(
        "form input[name=website]",
      );
      expect(trap?.tabIndex).toBe(-1);
      expect(trap?.closest("[aria-hidden=true]")).not.toBeNull();
    }
  });

  it("runs Cloudflare's check only on a form given back for it, under the page's nonce", () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    expect(shopPage(TOKEN, shop, null, "", "n1")).not.toContain("<script");
    expect(payPage(TOKEN, view("PAYABLE"), null, "n1")).not.toContain(
      "<script",
    );
    for (const html of [
      shopPayPage(
        TOKEN,
        shop,
        { amount: "500", basket: null },
        "HUMAN_CHECK_REQUIRED",
        "n1",
      ),
      payPage(TOKEN, view("PAYABLE"), "HUMAN_CHECK_REQUIRED", "n1"),
    ]) {
      const page = dom(html);
      expect(page.querySelector("script")?.getAttribute("nonce")).toBe("n1");
      expect(
        page.querySelector<HTMLElement>("form .cf-turnstile")?.dataset.sitekey,
      ).toBe("site-key");
    }
    vi.unstubAllEnvs();
  });
});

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
    // The network is read from the number, and asked only after a failed try.
    const networks = (html: string) =>
      [...dom(html).querySelectorAll("input[type=radio]")].map((radio) =>
        radio.getAttribute("value"),
      );
    expect(networks(html)).toEqual([]);
    expect(networks(payPage(TOKEN, view("FAILED")))).toEqual([
      "MTN",
      "TELECEL",
      "AT",
    ]);
    expect(page.querySelector("link[rel=icon]")?.getAttribute("href")).toBe(
      "/favicon.ico",
    );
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
      "I agree to get offers and news from Ama's Provisions by SMS. I can stop them at any time.",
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

  it("asks for the network's code when there is one, and never reloads under it", () => {
    const html = payPage(TOKEN, view("WAITING", { needsCode: true }));
    const page = dom(html);
    expect(page.querySelector("form")?.getAttribute("action")).toBe(
      `/pay/${TOKEN}/code`,
    );
    expect(page.querySelector("#code")?.getAttribute("autocomplete")).toBe(
      "one-time-code",
    );
    expect(html).not.toContain('http-equiv="refresh"');
    expect(text(html)).not.toContain("Approve on your phone");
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
    brand: {
      contactPhone: "+233302123456",
      logoUrl: "/images/b/x.png",
      tagline: "Fresh <daily>",
    },
    branch: "Makola Market Main Shop",
    business: "Ama's <b>Provisions</b>",
    footer: null,
    lines: [{ count: "500", lineTotal: "25000", name: "Milo 400g, dozen" }],
    number: "K7-000123",
    occurredAt: "2026-11-09T14:05:00.000Z",
    phone: null,
    tax: null,
    tenders: [
      { amount: "20000", method: "QR", verified: true },
      { amount: "5000", method: "CASH", verified: false },
    ],
    tin: null,
    total: "25000",
  };

  it("shows the shop, what was bought and how it was paid, with no script", () => {
    const html = receiptPage(receipt, "tok");
    const page = dom(html);
    expect(receiptPage(receipt, "tok")).toContain(
      'src="/api/v1/images/b/x.png"',
    );
    expect(receiptPage(receipt, "tok")).toContain("Fresh &lt;daily&gt;");
    expect(html).not.toMatch(/<script/i);
    expect(page.querySelector("b")).toBeNull();
    expect(page.querySelector("h1")?.textContent).toBe(
      "Ama's <b>Provisions</b>",
    );
    expect(text(html)).toContain("GHS 250.00");
    expect(page.querySelector(".paper .kind")?.textContent).toBe("Receipt");
    expect(text(html)).toContain("K7-000123");
    expect(text(html)).toContain("9 Nov 2026, 14:05");
    expect(text(html)).toContain("Milo 400g, dozen");
    expect(text(html)).toContain("0.5 bought");
    expect(text(html)).toContain("Confirmed by the mobile money provider");
    expect(text(html)).toContain("Recorded by the shop");
  });

  it("shows part of the customer's number and the shop's own line, where there are any", () => {
    expect(text(receiptPage(receipt, "tok"))).not.toContain("For the customer");
    const html = receiptPage(
      {
        ...receipt,
        footer: "No returns after 7 days <script>",
        phone: "024 *** 4567",
      },
      "tok",
    );
    expect(text(html)).toContain("For the customer on 024 *** 4567");
    expect(text(html)).toContain("No returns after 7 days <script>");
    expect(html).not.toMatch(/<script/i);
  });

  it("shows the tax by rule with the TIN, on a sale that carried tax", () => {
    expect(text(receiptPage(receipt, "tok"))).not.toContain("Tax in all");
    const html = receiptPage(
      {
        ...receipt,
        tax: {
          inclusive: false,
          parts: [
            { amount: "3125", name: "VAT <i>", rateBp: 1500 },
            { amount: "521", name: "NHIL", rateBp: 250 },
          ],
          total: "3646",
        },
        tin: "C0012345679",
      },
      "tok",
    );
    expect(dom(html).querySelector("i")).toBeNull();
    expect(text(html)).toContain("VAT <i>, 15%");
    expect(text(html)).toContain("GHS 31.25");
    expect(text(html)).toContain("NHIL, 2.5%");
    expect(text(html)).toContain("Tax in all");
    expect(text(html)).toContain("added to the prices");
    expect(text(html)).toContain("TIN C0012345679");
  });

  it("says so when there was nothing to pay or nothing listed", () => {
    const html = receiptPage(
      {
        ...receipt,
        lines: [],
        tenders: [],
        total: "0",
      },
      "tok",
    );
    expect(text(html)).toContain("There was nothing to pay.");
    expect(text(html)).toContain("Goods");
    expect(text(html)).not.toContain("bought");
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

describe("a shop's own QR page", () => {
  const shop: ShopPayView = {
    branch: "Main shop",
    business: "Ama's Provisions",
    hasItems: false,
    logoUrl: null,
    maxAmount: "200000",
    minAmount: "100",
    paused: false,
  };

  it("asks a shop with no products only how much, and for the number on the next page", () => {
    const html = shopPage(TOKEN, shop, null, "", "n1");
    const page = dom(html);
    expect(page.querySelector("h1")?.textContent).toBe("Ama's Provisions");
    expect(text(html)).toContain("Main shop");
    const form = page.querySelector("form");
    expect(form?.getAttribute("method")).toBe("get");
    expect(form?.getAttribute("action")).toBe(`/shop/${TOKEN}/pay`);
    const amount = page.querySelector("#amount");
    expect(amount?.getAttribute("inputmode")).toBe("decimal");
    expect(amount?.hasAttribute("required")).toBe(true);
    expect(text(html)).toContain("From GHS 1.00 to GHS 2,000.00");
    expect(page.querySelector("#msisdn")).toBeNull();
    expect(page.querySelectorAll("script")).toHaveLength(0);
    expect(page.querySelector("[role=alert]")).toBeNull();
  });

  it("then asks for the MoMo number, saying what it is for and what will happen", () => {
    const basket = {
      lines: [
        { count: 2, name: "Milo <400g>", total: "9000", unitId: "u1" },
        { count: 1, name: "Soap", total: "600", unitId: "u2" },
      ],
      taxAdded: "144",
      total: "9744",
    };
    const html = shopPayPage(TOKEN, shop, { amount: "9744", basket });
    const page = dom(html);
    for (const words of [
      "GHS 97.44",
      "2 x Milo <400g>",
      "Tax in the total",
      "Enter your MoMo number. You will get a prompt on that phone",
    ])
      expect(text(html)).toContain(words);
    const form = page.querySelector("form");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe(`/shop/${TOKEN}/submit`);
    expect(
      [...page.querySelectorAll<HTMLInputElement>("input[name=i]")].map(
        (one) => one.value,
      ),
    ).toEqual(["u1:2", "u2:1"]);
    expect(
      page.querySelector<HTMLInputElement>("input[name=amount]")?.value,
    ).toBe("9744");
    expect(page.querySelector("#msisdn")?.getAttribute("name")).toBe("msisdn");
    expect(text(html)).toMatch(/never ask for your MoMo PIN/);
    expect(page.querySelectorAll("script")).toHaveLength(0);
  });

  it("gives the amount back with what was wrong with it", () => {
    const page = dom(shopPage(TOKEN, shop, "amount", "0.50"));
    const amount = page.querySelector("#amount");
    expect(amount?.getAttribute("value")).toBe("0.50");
    expect(amount?.getAttribute("aria-invalid")).toBe("true");
    expect(amount?.getAttribute("aria-describedby")).toBe(
      "amount-help amount-error",
    );
    expect(page.querySelector("#amount-error")?.textContent).toMatch(
      /from GHS 1.00 to GHS 2,000.00/,
    );
  });

  it("marks a number that is not a Ghana mobile number, and says a refusal plainly", () => {
    const paying = { amount: "2500", basket: null };
    const wrong = dom(shopPayPage(TOKEN, shop, paying, "number"));
    expect(wrong.querySelector("#msisdn")?.getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(
      dom(shopPayPage(TOKEN, shop, paying, "AMOUNT_MISMATCH")).querySelector(
        "[role=alert]",
      )?.textContent,
    ).toMatch(/price has just changed/);
    expect(
      dom(
        shopPayPage(TOKEN, shop, paying, "PAYMENT_RATE_LIMITED"),
      ).querySelector("[role=alert]")?.textContent,
    ).toMatch(/Wait ten minutes/);
    expect(
      dom(shopPage(TOKEN, shop, "NO_ACTIVE_SETTLEMENT_ACCOUNT")).querySelector(
        "[role=alert]",
      )?.textContent,
    ).toMatch(/cannot take mobile money/);
  });

  it("escapes what the shop and the customer wrote", () => {
    const html = shopPage(
      TOKEN,
      {
        ...shop,
        branch: "<b>Kejetia</b>",
        business: '<script>alert("x")</script>',
      },
      "amount",
      '"><script>1</script>',
    );
    const page = dom(html);
    expect(page.querySelectorAll("script, b")).toHaveLength(0);
    expect(page.querySelector("h1")?.textContent).toBe(
      '<script>alert("x")</script>',
    );
    expect(page.querySelector("#amount")?.getAttribute("value")).toBe(
      '"><script>1</script>',
    );
  });

  it("says a replaced code does not work, and that nothing was paid", () => {
    expect(text(notFoundPage("shop"))).toMatch(
      /shop code does not work.*Nothing was paid/,
    );
  });
});

describe("paying what a customer owes", () => {
  const owed = (state: PayView["state"]) =>
    view(state, { items: [], number: "R-482913", purpose: "CREDIT_REPAYMENT" });

  it("says it is for what is owed, to whom and how much, and asks for the wallet", () => {
    const html = payPage(TOKEN, owed("PAYABLE"));
    const page = dom(html);
    expect(page.querySelector("h1")?.textContent).toBe("Ama's Provisions");
    expect(text(html)).toContain("Paying what you owe, reference R-482913");
    expect(text(html)).not.toContain("Sale");
    expect(text(html)).not.toContain("What you are buying");
    expect(page.querySelector("button")?.textContent).toBe("Pay GHS 90.00");
    expect(page.querySelector("form")?.getAttribute("action")).toBe(
      `/pay/${TOKEN}/submit`,
    );
  });

  it("says a link that ran out is a link, and that paid is paid", () => {
    expect(text(payPage(TOKEN, owed("EXPIRED")))).toMatch(
      /This link has expired.*Ask the shop for a new link/,
    );
    const paid = text(payPage(TOKEN, owed("PAID")));
    expect(paid).toContain("For what you owed, reference R-482913");
    expect(paid).toMatch(/The shop has been told/);
  });
});

describe("while mobile money is paused across Omari", () => {
  it("says so on a sale's page and asks for nothing", () => {
    const html = payPage(TOKEN, view("PAYABLE", { paused: true }));
    const page = dom(html);
    expect(text(html)).toMatch(
      /Mobile money is not available right now.*Nothing was charged.*another way/,
    );
    expect(page.querySelector("form")).toBeNull();
    expect(page.querySelector("#msisdn")).toBeNull();
    // Who is being paid and how much still show.
    expect(page.querySelector("h1")?.textContent).toBe("Ama's Provisions");
    expect(text(html)).toContain("GHS 90.00");
  });

  it("still shows a payment already under way, and one already made", () => {
    expect(text(payPage(TOKEN, view("WAITING", { paused: true })))).toContain(
      "Approve on your phone",
    );
    expect(text(payPage(TOKEN, view("PAID", { paused: true })))).not.toContain(
      "not available",
    );
  });

  it("says so on a shop's own QR page", () => {
    const html = shopPage(TOKEN, {
      branch: "Main shop",
      business: "Ama's Provisions",
      hasItems: false,
      logoUrl: null,
      maxAmount: "200000",
      minAmount: "100",
      paused: true,
    });
    const page = dom(html);
    expect(page.querySelector("form")).toBeNull();
    expect(text(html)).toMatch(/Mobile money is not available right now/);
    expect(page.querySelector("h1")?.textContent).toBe("Ama's Provisions");
  });
});

describe("a business paying Omari for SMS credits", () => {
  const purchase = (state: PayView["state"]) =>
    view(state, {
      amount: "5000",
      business: "Omari",
      items: [{ count: "1000", lineTotal: "5000", name: "1,000 SMS credits" }],
      number: "P-000123",
      purpose: "PLATFORM",
      saleTotal: "5000",
    });

  it("asks for the wallet and nothing about messages, and says what is bought", () => {
    const html = payPage(TOKEN, purchase("PAYABLE"));
    const page = dom(html);
    expect(page.querySelector("h1")?.textContent).toBe("Omari");
    expect(page.querySelector("input[name=optIn]")).toBeNull();
    expect(page.querySelector("input[name=msisdn]")).not.toBeNull();
    expect(text(html)).toContain("1,000 SMS credits");
    expect(text(html)).toContain("Purchase P-000123");
    // It is not a shop being vouched for.
    expect(text(html)).not.toContain("Verified business");
  });

  it("says what was paid for is on the account once it is paid, and what to do when it lapsed", () => {
    // The same page takes SMS credits and a month of a plan: it names neither.
    const paid = text(payPage(TOKEN, purchase("PAID")));
    expect(paid).toContain("What you paid for is on your Omari account now.");
    expect(paid).not.toContain("SMS credits have been added");
    expect(text(payPage(TOKEN, purchase("EXPIRED")))).toContain(
      "This purchase has expired",
    );
  });
});

describe("a customer's stop page", () => {
  const stop = (change: object = {}) =>
    stopPage(TOKEN, {
      business: "Ama's <b>Provisions</b>",
      canUndo: false,
      state: "GRANTED",
      ...change,
    });

  it("stops by one button that posts, names the business, and runs no script", () => {
    const page = dom(stop());
    expect(page.querySelector("h1")?.textContent).toBe(
      "Stop messages from Ama's <b>Provisions</b>?",
    );
    // The name is text, never markup.
    expect(page.querySelector("h1 b")).toBeNull();
    const form = page.querySelector("form");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe(`/stop/${TOKEN}/submit`);
    expect(
      form?.querySelector("input[name=action]")?.getAttribute("value"),
    ).toBe("STOP");
    expect(page.querySelectorAll("form")).toHaveLength(1);
    expect(page.querySelector("script")).toBeNull();
    expect(text(stop())).toContain("Receipts for what you buy");
  });

  it("says it is done, for this business only, and lets a slip be undone for a moment", () => {
    const done = dom(stop({ canUndo: true, state: "WITHDRAWN" }));
    expect(done.querySelector("h1")?.textContent).toContain(
      "You will get no more offers from",
    );
    expect(
      done.querySelector("input[name=action]")?.getAttribute("value"),
    ).toBe("UNDO");
    expect(text(stop({ state: "WITHDRAWN" }))).toContain("only");
    // Later, there is nothing to press.
    expect(dom(stop({ state: "WITHDRAWN" })).querySelector("form")).toBeNull();
    expect(dom(stop({ state: "NONE" })).querySelector("form")).toBeNull();
    expect(text(notFoundPage("stop"))).toContain("This link does not work");
  });
});
