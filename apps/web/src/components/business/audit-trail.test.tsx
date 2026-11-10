import { describe, expect, it } from "vitest";

import { actionWords, shown, whoWords } from "./audit-trail";

describe("the words of the audit trail", () => {
  it("says what was done plainly, and reads an unknown action as its own name", () => {
    expect(actionWords("staff.removed")).toBe("Staff member removed");
    expect(actionWords("merchant.record_opened")).toBe(
      "Business record opened",
    );
    expect(actionWords("stock.write_off_posted")).toBe(
      "Stock write off posted",
    );
  });

  it("names staff as the business knows them, and Omari only as Omari", () => {
    expect(whoWords({ kind: "STAFF", name: "Adwoa" })).toBe("Adwoa");
    expect(whoWords({ kind: "STAFF", name: null })).toBe("A member of staff");
    expect(whoWords({ kind: "OMARI", name: null })).toBe("Omari");
    expect(whoWords({ kind: "SYSTEM", name: null })).toBe(
      "Omari, automatically",
    );
  });

  it("reads held values as words", () => {
    expect(shown("STOCK_KEEPER")).toBe("Stock keeper");
    expect(shown("Makola Main Shop")).toBe("Makola Main Shop");
    expect(shown(true)).toBe("Yes");
    expect(shown([])).toBe("None");
    expect(shown(["CASHIER", 2])).toBe("Cashier, 2");
    expect(shown(null)).toBe("Nothing");
    expect(shown({ a: 1 })).toBe('{"a":1}');
  });
});
