import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { KitReference } from "./kit-reference";
import { Providers } from "./providers";

describe("KitReference", () => {
  it("draws every section of the kit and the whole error set", () => {
    render(
      <Providers nonce={undefined}>
        <KitReference />
      </Providers>,
    );
    for (const section of [
      "Type",
      "Status",
      "Buttons",
      "Fields",
      "Table",
      "Tabs, cards and loading",
      "Overlays",
      "Error pages",
    ])
      expect(
        screen.getByRole("heading", { level: 2, name: section }),
      ).toBeTruthy();
    for (const code of ["403", "404", "500", "Maintenance"])
      expect(screen.getByText(code)).toBeTruthy();
  });
});
