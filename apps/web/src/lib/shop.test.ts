import type { ShopItem, ShopPayView } from "@omari/core";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as payStep } from "@/app/(pay)/shop/[token]/pay/route";
import { POST as submit } from "@/app/(pay)/shop/[token]/submit/route";

import { shopPage } from "./pay-html";
import { SHOP_SCRIPT } from "./shop-script";

/*
 * The QR page as a customer uses it: finding and picking things, going on
 * to the number, and what each step carries to the next.
 */
const TOKEN = "0123456789abcdefghijkl";
const [SHOES, POLISH] = [
  "01a044d1-abbb-7571-99e6-19b7705b92e2",
  "01a044d1-abbb-7571-99e6-19b7705b92e3",
];
const shop: ShopPayView = {
  branch: "Main shop",
  business: "Ama's Provisions",
  hasItems: true,
  logoUrl: null,
  maxAmount: "30000",
  minAmount: "100",
  paused: false,
};
const thing = (unitId: string, name: string, price: string): ShopItem => ({
  imageUrl: null,
  name,
  price,
  unit: "piece",
  unitId,
});
const answers = (status: number, body: unknown) =>
  vi.fn((_url: string) =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
const click = (label: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent) === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  found.click();
};
const picked = () =>
  [...document.querySelectorAll<HTMLInputElement>("input[name=i]")].map(
    (one) => one.value,
  );
const words = (id: string) => document.getElementById(id)?.textContent ?? "";

/** Runs what the page carries, as the text it is sent as. */
const runPage = () => {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the script itself is what is tested
  new Function(SHOP_SCRIPT)();
};

/** Opens the page and runs what it carries, as a browser does. */
async function open(items: ShopItem[], recent = true) {
  const fetched = answers(200, { items, recent });
  vi.stubGlobal("fetch", fetched);
  document.documentElement.innerHTML = shopPage(TOKEN, shop, null, "", "n1");
  runPage();
  await vi.waitFor(() => {
    expect(document.querySelectorAll("#list li")).toHaveLength(items.length);
  });
  return fetched;
}

beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("picking what was bought", () => {
  it("shows what was bought lately, adds up what is picked and carries it on", async () => {
    await open([
      thing(SHOES, "Green shoes", "12000"),
      thing(POLISH, "<b>Polish</b>", "1550"),
    ]);
    expect(words("title")).toBe("Bought here lately");
    // A name is words, never markup.
    expect(document.querySelector("#list b")).toBeNull();
    const bar = document.getElementById("bar") as HTMLFormElement;
    expect(bar.hidden).toBe(true);
    click("Add <b>Polish</b>");
    click("One more, <b>Polish</b>");
    click("Add Green shoes");
    expect(bar.hidden).toBe(false);
    expect(words("pay")).toBe("Pay GHS 151.00");
    expect(picked()).toEqual([`${POLISH}:2`, `${SHOES}:1`]);
    expect(bar.getAttribute("action")).toBe(`/shop/${TOKEN}/pay`);
    click("One fewer, Green shoes");
    expect(picked()).toEqual([`${POLISH}:2`]);

    // Going on and coming back loses nothing.
    await open([thing(SHOES, "Green shoes", "12000")]);
    expect(picked()).toEqual([`${POLISH}:2`]);
    expect(words("things")).toBe("What you picked: 2 things");

    // One of them is no longer sold: it could never be paid, so none is kept.
    document.documentElement.innerHTML = shopPage(
      TOKEN,
      shop,
      "NOT_FOUND",
      "",
      "n1",
    );
    runPage();
    expect(picked()).toEqual([]);
  });

  it("looks for what is typed, and says so when there is nothing", async () => {
    const fetched = await open([]);
    const box = document.getElementById("find") as HTMLInputElement;
    box.value = "shoe & polish";
    box.dispatchEvent(new Event("input"));
    await vi.waitFor(() => {
      expect(words("said")).toContain('Nothing here is called "shoe & polish"');
    });
    expect(fetched.mock.calls.at(-1)?.[0]).toBe(
      `/api/v1/shop/${TOKEN}/items?search=shoe%20%26%20polish`,
    );
  });

  it("stops at the most one payment may be", async () => {
    await open([thing(SHOES, "Green shoes", "12000")]);
    click("Add Green shoes");
    click("One more, Green shoes");
    const pay = document.getElementById("pay") as HTMLButtonElement;
    expect(pay.disabled).toBe(false);
    click("One more, Green shoes");
    expect(pay.disabled).toBe(true);
    expect(pay.textContent).toBe("The most in one payment is GHS 300.00");
  });

  it("still takes an amount when the list cannot be read", async () => {
    vi.stubGlobal("fetch", answers(500, {}));
    document.documentElement.innerHTML = shopPage(TOKEN, shop, null, "", "n1");
    runPage();
    await vi.waitFor(() => {
      expect(words("said")).toContain("enter the amount below");
    });
    expect(document.querySelector("#amount")).not.toBeNull();
  });
});

describe("going on to the number", () => {
  const at = { params: Promise.resolve({ token: TOKEN }) };
  const step = (query: string) =>
    payStep(new Request(`https://omari.test/shop/x/pay?${query}`), at);
  const where = (response: Response) => response.headers.get("Location");
  /** The shop's own view first, then what its basket comes to. */
  const api = (status: number, basket: unknown) => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith("/basket")
            ? new Response(JSON.stringify(basket), { status })
            : new Response(JSON.stringify(shop)),
        ),
      ),
    );
  };

  it("prices what was picked again, and sends back what cannot be bought", async () => {
    api(200, {
      lines: [{ count: 1, name: "Shoes", total: "12000", unitId: SHOES }],
      taxAdded: "0",
      total: "12000",
    });
    const html = await (await step(`i=${SHOES}:1`)).text();
    expect(html).toContain("GHS 120.00");
    expect(html).toContain("Send me the prompt");
    expect(where(await step("i=junk"))).toContain("problem=NOT_FOUND");
    api(409, { code: "EXPIRED_STOCK" });
    expect(where(await step(`i=${SHOES}:1`))).toContain(
      "problem=EXPIRED_STOCK",
    );
  });

  it("takes an amount within the limits, and gives any other back", async () => {
    api(200, {});
    expect(await (await step("amount=12.50")).text()).toContain("GHS 12.50");
    for (const amount of ["", "abc", "0.50", "300.01"])
      expect(where(await step(`amount=${amount}`))).toContain("problem=amount");
  });

  it("sends the number with what it is for, and keeps what it is for on a refusal", async () => {
    const send = (fields: [string, string][]) => {
      const body = new FormData();
      for (const [name, value] of fields) body.append(name, value);
      return submit(
        new Request("https://omari.test/x", { body, method: "POST" }),
        at,
      );
    };
    const fetched = answers(201, { payToken: "abc" });
    vi.stubGlobal("fetch", fetched);
    const fields: [string, string][] = [
      ["i", `${SHOES}:2`],
      ["amount", "24000"],
    ];
    expect(where(await send([...fields, ["msisdn", "024 123 4567"]]))).toBe(
      "/pay/abc",
    );
    const [, sent] = fetched.mock.calls[0] as unknown as [
      string,
      { body: string },
    ];
    expect(JSON.parse(sent.body)).toMatchObject({
      amount: "24000",
      items: [{ count: 2, unitId: SHOES }],
    });
    const wrong = where(await send([...fields, ["msisdn", "12"]]));
    expect(wrong).toContain(encodeURIComponent(`${SHOES}:2`));
    expect(wrong).toContain("problem=number");
    expect(wrong).not.toContain("msisdn");
    vi.stubGlobal("fetch", answers(422, { code: "AMOUNT_MISMATCH" }));
    expect(where(await send([...fields, ["msisdn", "0241234567"]]))).toContain(
      "problem=AMOUNT_MISMATCH",
    );
    expect(
      where(
        await send([
          ["amount", "1250"],
          ["msisdn", "12"],
        ]),
      ),
    ).toBe(`/shop/${TOKEN}/pay?amount=12.50&problem=number`);
  });
});
