import { describe, expect, it } from "vitest";

import { toCsv } from "./reports";

describe("a report as a sheet", () => {
  it("quotes what must be quoted and never lets a name be read as a formula", () => {
    expect(
      toCsv([
        ["Name", "Amount"],
        ['Ama "Big" Mensah, Makola', "45.00"],
        ["=HYPERLINK(1)", "-106.00"],
        ["+233", "@x"],
        ["-rice", "-1.5e3"],
      ]),
    ).toBe(
      [
        "Name,Amount",
        '"Ama ""Big"" Mensah, Makola",45.00',
        "'=HYPERLINK(1),-106.00",
        "'+233,'@x",
        "'-rice,'-1.5e3",
      ].join("\r\n"),
    );
  });
});
