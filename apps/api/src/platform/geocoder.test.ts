import { describe, expect, it } from "vitest";

import { placeWords } from "./geocoder";

describe("placeWords", () => {
  it("names a place nearest first", () => {
    expect(
      placeWords({
        city: "Accra",
        country: "Ghana",
        road: "Kojo Thompson Road",
        state: "Greater Accra Region",
        suburb: "Tudu",
      }),
    ).toBe("Kojo Thompson Road, Tudu, Accra");
  });

  it("says a name once, and falls back to the town or village", () => {
    expect(placeWords({ hamlet: "Abokobi", village: "Abokobi" })).toBe(
      "Abokobi",
    );
    expect(placeWords({ town: "Techiman" })).toBe("Techiman");
  });

  it("is null when the map knows no name", () => {
    expect(placeWords({ country: "Ghana" })).toBeNull();
    expect(placeWords({ road: 7 })).toBeNull();
  });
});
