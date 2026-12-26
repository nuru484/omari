import { expect, it } from "vitest";

import { posterHtml } from "./shop-poster";

it("prints the shop's own code, with nothing in its name run as a page", () => {
  const html = posterHtml(
    {
      branchId: "b",
      branchName: "Madina",
      businessName: "Ama <b> & Sons",
      path: "/shop/abc",
      serial: "K7F2",
      since: "2026-12-01T00:00:00.000Z",
      ussd: { dial: "*713#", shopCode: "1234" },
    },
    "https://omari.example/shop/abc",
  );
  expect(html).toContain("Scan to pay");
  expect(html).toContain("Ama &lt;b&gt; &amp; Sons");
  expect(html).toContain("shop code <b>1234</b>");
  expect(html).toContain("Code K7F2");
  expect(html).toMatch(/<path d="M\d/);
});
