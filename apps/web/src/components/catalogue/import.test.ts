import { describe, expect, it } from "vitest";

import { problemsSheet } from "./import";

describe("problemsSheet", () => {
  it("writes the problems as a sheet a spreadsheet opens", () => {
    expect(
      problemsSheet([
        { column: "price", line: 4, message: "Enter a price, such as 4.50." },
        { column: null, line: 9, message: 'Two "units" have the same name.' },
      ]),
    ).toBe(
      'line,column,problem\r\n4,price,"Enter a price, such as 4.50."\r\n9,,"Two ""units"" have the same name."',
    );
  });
});
