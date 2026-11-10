import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useAppSelector } from "@/redux/hooks";

import { Providers } from "./providers";

function ReadsStore() {
  const ready = useAppSelector((state) => state.api.config.online);
  return <p>{ready ? "store ready" : "store missing"}</p>;
}

describe("Providers", () => {
  it("gives children the store", () => {
    render(
      <Providers nonce={undefined}>
        <ReadsStore />
      </Providers>,
    );
    expect(screen.getByText("store ready")).toBeTruthy();
  });
});
