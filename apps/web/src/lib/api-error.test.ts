import { ERRORS } from "@omari/core";
import { describe, expect, it } from "vitest";

import { shownError } from "./api-error";

describe("shownError", () => {
  it("shows the catalogue's message for a known code, with the request id", () => {
    const shown = shownError({
      status: 409,
      data: {
        code: "CONFLICT",
        message: "row version 3 != 4",
        requestId: "req-1",
      },
    });
    expect(shown).toEqual({
      code: "CONFLICT",
      message: ERRORS.CONFLICT.message,
      requestId: "req-1",
    });
  });

  it("never shows the server's own text, even for an unknown code", () => {
    const shown = shownError({
      status: 500,
      data: { code: "NOT_A_CODE", message: "SELECT * FROM", requestId: "r" },
    });
    expect(shown).toEqual({ message: ERRORS.INTERNAL.message, requestId: "r" });
  });

  it("says the connection is down when the request never arrived", () => {
    expect(shownError({ status: "FETCH_ERROR", error: "x" }).message).toMatch(
      /connection/i,
    );
  });

  it("falls back to the internal message for a body that is not the envelope", () => {
    expect(
      shownError({ status: 502, data: "<html>Bad gateway</html>" }),
    ).toEqual({ message: ERRORS.INTERNAL.message });
    expect(shownError({ message: "thrown in a reducer" })).toEqual({
      message: ERRORS.INTERNAL.message,
    });
  });
});
