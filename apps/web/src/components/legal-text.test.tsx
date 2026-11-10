import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LegalText } from "./legal-text";

describe("LegalText", () => {
  it("draws headings, paragraphs and lists, and markup as plain words", () => {
    const { container } = render(
      <LegalText
        body={
          "# Terms\n\nOmari is not a bank.\n\n## Fees\n- One\n- <b>Two</b>\n\n<script>alert(1)</script>"
        }
      />,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Terms" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: "Fees" }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["One", "<b>Two</b>"]);
    expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy();
    expect(container.querySelector("script, b")).toBeNull();
  });
});
