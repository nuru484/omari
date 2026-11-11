import { describe, expect, it } from "vitest";

import {
  audienceWord,
  campaignMessage,
  campaignWord,
  isSmsDaytime,
  nextSmsDaytime,
  zAudience,
  zCampaignStart,
} from "./campaigns";

const at = (time: string) => new Date(`2026-11-11T${time}Z`);

describe("a message to customers", () => {
  it("fills in the customer and the business, and always ends with the stop link", () => {
    expect(
      campaignMessage(
        "Hello {name}, new stock at {business}. {name}, come early.",
        { business: "Adwoa's Provisions", name: "Abena" },
        "https://pay.example/stop/abc",
      ),
    ).toBe(
      "Hello Abena, new stock at Adwoa's Provisions. Abena, come early. Stop: https://pay.example/stop/abc",
    );
  });

  it("greets a customer known only by a number as a customer", () => {
    expect(
      campaignMessage(
        "Hello {name}",
        { business: "Shop", name: "024 123 4567" },
        "u",
      ),
    ).toBe("Hello Customer Stop: u");
  });

  it("takes a text of 1 to 480 characters and a known audience", () => {
    const start = {
      audience: { kind: "ALL" },
      id: "01900000-0000-7000-8000-000000000001",
      sendAt: null,
      text: "  Hello  ",
    };
    expect(zCampaignStart.parse(start).text).toBe("Hello");
    expect(zCampaignStart.safeParse({ ...start, text: " " }).success).toBe(
      false,
    );
    expect(
      zCampaignStart.safeParse({ ...start, text: "x".repeat(481) }).success,
    ).toBe(false);
    expect(zAudience.safeParse({ kind: "EVERYONE" }).success).toBe(false);
    expect(
      zAudience.safeParse({ bought: true, days: 0, kind: "LAST_PURCHASE" })
        .success,
    ).toBe(false);
  });

  it("names its audience in words", () => {
    expect(audienceWord({ kind: "ALL" })).toBe(
      "Everyone who agreed to messages",
    );
    expect(
      audienceWord({ bought: false, days: 30, kind: "LAST_PURCHASE" }),
    ).toBe("Those who have not bought in the last 30 days");
    expect(audienceWord({ bought: true, days: 1, kind: "LAST_PURCHASE" })).toBe(
      "Those who bought in the last day",
    );
    expect(
      audienceWord(
        { kind: "PRODUCT", productId: "p" },
        { product: "Milo 400g" },
      ),
    ).toBe("Those who bought Milo 400g");
    expect(audienceWord({ branchId: "b", kind: "BRANCH" })).toBe(
      "Those who bought at a branch",
    );
  });
});

describe("the hours messages go out", () => {
  it("are 8 in the morning to 8 at night, Ghana time", () => {
    expect(isSmsDaytime(at("07:59:59"))).toBe(false);
    expect(isSmsDaytime(at("08:00:00"))).toBe(true);
    expect(isSmsDaytime(at("19:59:59"))).toBe(true);
    expect(isSmsDaytime(at("20:00:00"))).toBe(false);
  });

  it("put a message started at night at the next 8 in the morning", () => {
    expect(nextSmsDaytime(at("12:30:00"))).toEqual(at("12:30:00"));
    expect(nextSmsDaytime(at("03:15:00"))).toEqual(at("08:00:00"));
    expect(nextSmsDaytime(at("21:40:00"))).toEqual(
      new Date("2026-11-12T08:00:00Z"),
    );
  });

  it("say where a message stands", () => {
    const row = {
      heldByOmari: false,
      pausedFor: null,
      sendAt: "2026-11-11T09:00:00Z",
      status: "SENDING" as const,
    };
    expect(campaignWord(row, at("10:00:00"))).toBe("Sending");
    expect(campaignWord(row, at("21:00:00"))).toBe(
      "Waiting for 8 in the morning",
    );
    expect(campaignWord({ ...row, status: "SCHEDULED" }, at("08:30:00"))).toBe(
      "Scheduled",
    );
    expect(
      campaignWord(
        { ...row, pausedFor: "NO_CREDITS", status: "PAUSED" },
        at("10:00:00"),
      ),
    ).toBe("Paused: out of SMS credits");
    expect(campaignWord({ ...row, heldByOmari: true }, at("10:00:00"))).toBe(
      "Stopped by Omari",
    );
    expect(campaignWord({ ...row, heldByOmari: true, status: "DONE" })).toBe(
      "Sent",
    );
  });
});
