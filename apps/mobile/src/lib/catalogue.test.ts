import { emptyDraft, newUnit } from "@omari/core";
import { describe, expect, it } from "vitest";

import { placeBarcode, priceLine, scannedBarcode } from "./catalogue";

describe("scannedBarcode", () => {
  it("keeps what a product can carry and refuses the rest", () => {
    expect(scannedBarcode(" 6001068627301 ")).toBe("6001068627301");
    expect(scannedBarcode("SHOP-0042")).toBe("SHOP-0042");
    expect(scannedBarcode("https://example.com/p/1")).toBeNull();
    expect(scannedBarcode("")).toBeNull();
  });
});

describe("placeBarcode", () => {
  it("fills the first way it is sold that has no barcode", () => {
    const draft = emptyDraft();
    const [piece] = draft.variants[0]?.units ?? [];
    if (piece) piece.barcode = "11112222";
    draft.variants[0]?.units.push({ ...newUnit(), name: "carton" });

    expect(placeBarcode(draft, "33334444")).toBe(true);
    expect(draft.variants[0]?.units.map((unit) => unit.barcode)).toEqual([
      "11112222",
      "33334444",
    ]);
    expect(placeBarcode(draft, "55556666")).toBe(false);
  });
});

describe("priceLine", () => {
  it("says one price, a range, or that there is none", () => {
    expect(priceLine({ priceFrom: "450", priceTo: "450" })).toBe("GHS 4.50");
    expect(priceLine({ priceFrom: "450", priceTo: "105000" })).toBe(
      "GHS 4.50 to GHS 1,050.00",
    );
    expect(priceLine({ priceFrom: null, priceTo: null })).toBe("No price");
  });
});
