import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import RouteError from "./route-error";

describe("RouteError", () => {
  it("quotes the server's digest and tries again on request", () => {
    const retry = vi.fn();
    const error = Object.assign(new Error("hidden"), { digest: "2041887123" });
    render(<RouteError error={error} retry={retry} />);
    expect(screen.getByText("2041887123")).toBeTruthy();
    expect(screen.queryByText("hidden")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("quotes nothing for a thrown value that is not an Error", () => {
    render(<RouteError error={{ digest: "not-an-error" }} retry={vi.fn()} />);
    expect(screen.queryByText(/Reference/)).toBeNull();
  });
});
