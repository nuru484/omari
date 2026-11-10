import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ErrorState } from "./error-state";

describe("ErrorState", () => {
  it("names the status in words and quotes the reference", () => {
    render(
      <ErrorState
        code="500"
        title="Something went wrong"
        description="Try again."
        reference="req_123"
        actions={<button type="button">Try again</button>}
      />,
    );
    expect(screen.getByText("500")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 1, name: "Something went wrong" }),
    ).toBeTruthy();
    expect(screen.getByText("req_123")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("leaves out the reference and the actions when there are none", () => {
    render(<ErrorState code="404" title="Not found" description="Check it." />);
    expect(screen.queryByText(/Reference/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
