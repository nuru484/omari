import { describe, expect, it } from "vitest";

import { receiptHtml } from "./receipt";

const RECEIPT = {
  branch: "Madina",
  business: "Ama & Sons",
  customer: "<b>Kofi</b>",
  lines: [
    { amount: "9000", count: "2 piece", name: "Milo 400g", price: "4500" },
  ],
  link: "https://omari.test/r/abc",
  note: null,
  number: "K7-000001",
  paid: [{ amount: "9000", how: "Cash" }],
  tax: null,
  total: "9000",
  when: "26 Dec 2026, 09:57",
};

describe("a receipt to share", () => {
  it("says what was bought and paid, and nothing typed by anyone can break it", () => {
    const html = receiptHtml(RECEIPT);
    expect(html).not.toContain("<img");
    expect(
      receiptHtml(
        { ...RECEIPT, branch: "Madina" },
        { logo: "https://x.test/a.png", phone: "030 212 3456", tagline: "<i>" },
      ),
    ).toMatch(
      /<img src="https:\/\/x\.test\/a\.png"[\s\S]*&lt;i&gt;<br>Madina<br>030 212 3456/,
    );
    for (const said of [
      "Ama &amp; Sons",
      "Milo 400g",
      "GHS 90.00",
      "K7-000001",
      "https://omari.test/r/abc",
    ])
      expect(html).toContain(said);
    expect(html).toContain("&lt;b&gt;Kofi&lt;/b&gt;");
    expect(html).not.toContain("<b>Kofi");
  });
});
