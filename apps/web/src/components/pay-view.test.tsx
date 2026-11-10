import type { PayView as View } from "@omari/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PayView } from "./pay-view";

const TOKEN = "0123456789abcdefghijkl";
const view = (state: View["state"]): View => ({
  amount: "9000",
  business: "Ama's Provisions",
  number: "K7-000123",
  state,
});

describe("PayView", () => {
  it("names who is being paid and how much, and posts a plain form", () => {
    const { container } = render(
      <PayView token={TOKEN} view={view("PAYABLE")} />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Ama's Provisions" }),
    ).toBeTruthy();
    expect(screen.getByText("GHS 90.00")).toBeTruthy();
    const form = container.querySelector("form");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe(`/pay/${TOKEN}/submit`);
    expect(
      screen.getByLabelText("Your mobile money number").getAttribute("name"),
    ).toBe("msisdn");
    expect(
      screen.getAllByRole("radio").map((radio) => radio.getAttribute("value")),
    ).toEqual(["MTN", "TELECEL", "AT"]);
    expect(screen.getByRole("button", { name: "Pay GHS 90.00" })).toBeTruthy();
    expect(screen.getByText(/never ask for your MoMo PIN/)).toBeTruthy();
    // Design 11.3: the notice for paying customers is one tap away.
    expect(
      screen
        .getByRole("link", { name: "How Omari uses your number" })
        .getAttribute("href"),
    ).toBe("/privacy");
  });

  it("offers no second payment while one is being approved", () => {
    const { container } = render(
      <PayView token={TOKEN} view={view("WAITING")} />,
    );
    expect(
      screen.getByRole("heading", { name: "Approve on your phone" }),
    ).toBeTruthy();
    expect(container.querySelector("form")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Check again" }).getAttribute("href"),
    ).toBe(`/pay/${TOKEN}`);
  });

  it("says Paid in words, with the amount and the sale", () => {
    const { container } = render(<PayView token={TOKEN} view={view("PAID")} />);
    expect(screen.getByRole("heading", { name: "Paid" })).toBeTruthy();
    expect(screen.getByText("GHS 90.00")).toBeTruthy();
    expect(screen.getByText("K7-000123")).toBeTruthy();
    expect(container.querySelector("form")).toBeNull();
  });

  it("explains a failed payment and lets the customer try again", () => {
    const { container } = render(
      <PayView token={TOKEN} view={view("FAILED")} />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/did not go through/);
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("puts a bad number's message on the field, and any other refusal above the form", () => {
    render(
      <PayView
        token={TOKEN}
        view={view("PAYABLE")}
        error="VALIDATION_FAILED"
      />,
    );
    const field = screen.getByLabelText("Your mobile money number");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/Enter a Ghana mobile money number/)).toBeTruthy();

    render(
      <PayView
        token={TOKEN}
        view={view("PAYABLE")}
        error="PROVIDER_UNAVAILABLE"
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/not working/);
  });

  it("closes an expired sale without a form", () => {
    const { container } = render(
      <PayView token={TOKEN} view={view("EXPIRED")} />,
    );
    expect(
      screen.getByRole("heading", { name: "This sale has expired" }),
    ).toBeTruthy();
    expect(container.querySelector("form")).toBeNull();
  });
});
