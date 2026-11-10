import type { PayCodeView } from "@omari/core";

import { describe, expect, it } from "vitest";

import { readShopQr, shopLink } from "./shop-qr";

const code: PayCodeView = {
  branchId: "b",
  branchName: "Main shop",
  businessName: "Ama's Provisions",
  path: "/shop/0123456789abcdefghijkl",
  serial: "K7M2PQ",
  since: "2026-11-10T10:00:00.000Z",
  ussd: null,
};

describe("the shop's QR on a phone", () => {
  it("opens the web app's own address, beside its payment pages", () => {
    expect(shopLink("https://omari.example/pay", code)).toBe(
      "https://omari.example/shop/0123456789abcdefghijkl",
    );
    expect(shopLink("http://192.168.1.4:3000/pay/", code)).toBe(
      "http://192.168.1.4:3000/shop/0123456789abcdefghijkl",
    );
  });

  it("reads the branch's code and what was paid from it and not yet explained", async () => {
    const asked: string[] = [];
    const shop = await readShopQr({
      request: (method, path) => {
        asked.push(`${method} ${path}`);
        return Promise.resolve(
          path === "/pay-code" ? code : { sales: [{ id: "s1" }] },
        );
      },
    });
    expect(asked).toEqual(["GET /pay-code", "GET /sales/unexplained"]);
    expect(shop.code).toBe(code);
    expect(shop.unexplained).toEqual([{ id: "s1" }]);
  });
});
