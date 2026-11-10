import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignInForm } from "./sign-in-form";

const replace = vi.fn();
const signIn = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/redux/auth-api", () => ({
  useSignInMutation: () => [signIn, { isLoading: false }],
}));

const soon = (seconds: number) =>
  new Date(Date.now() + seconds * 1000).toISOString();
const refused = (code: string) => ({
  error: { data: { code }, status: 400 },
});

function fill(phone: string, password: string) {
  fireEvent.change(screen.getByLabelText("Phone number"), {
    target: { value: phone },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

beforeEach(() => {
  replace.mockReset();
  signIn.mockReset();
});

describe("SignInForm", () => {
  it("signs a known browser in and opens the dashboard", async () => {
    signIn.mockResolvedValue({ data: { step: "DONE" } });
    render(<SignInForm />);

    fill("024 123 4567", "kofi1234");

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/app");
    });
    expect(signIn).toHaveBeenCalledWith({
      password: "kofi1234",
      phone: "024 123 4567",
    });
  });

  it("asks nothing of the server for a number that is not Ghanaian, and says why", () => {
    render(<SignInForm />);

    fill("12345", "kofi1234");

    expect(signIn).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/Ghana phone number/);
    expect(
      screen.getByLabelText("Phone number").getAttribute("aria-invalid"),
    ).toBe("true");
  });

  it("shows the catalogue's sentence for wrong details, never the server's", async () => {
    signIn.mockResolvedValue(refused("INVALID_CREDENTIALS"));
    render(<SignInForm />);

    fill("024 123 4567", "wrong-password-1");

    expect(
      await screen.findByText("The phone number or password is not right."),
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("asks a new browser for the code, with the number it went to and a resend timer", async () => {
    signIn.mockResolvedValue({
      data: { expiresAt: soon(300), resendAt: soon(60), step: "CODE" },
    });
    render(<SignInForm />);

    fill("024 123 4567", "kofi1234");

    expect(await screen.findByText("024 123 4567")).toBeTruthy();
    expect(screen.getByLabelText("Code")).toBeTruthy();
    expect(screen.getByText(/new code in \d+ seconds/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Send the code again" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Sign in" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("sends the code with the same details, and opens the dashboard when it is right", async () => {
    signIn.mockResolvedValueOnce({
      data: { expiresAt: soon(300), resendAt: soon(60), step: "CODE" },
    });
    signIn.mockResolvedValueOnce({ data: { step: "DONE" } });
    render(<SignInForm />);
    fill("024 123 4567", "kofi1234");

    fireEvent.change(await screen.findByLabelText("Code"), {
      target: { value: "123456" },
    });

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/app");
    });
    expect(signIn).toHaveBeenLastCalledWith({
      code: "123456",
      password: "kofi1234",
      phone: "024 123 4567",
    });
  });

  it("clears a wrong code and says so, staying on the code step", async () => {
    signIn.mockResolvedValueOnce({
      data: { expiresAt: soon(300), resendAt: soon(60), step: "CODE" },
    });
    signIn.mockResolvedValueOnce(refused("OTP_INVALID"));
    render(<SignInForm />);
    fill("024 123 4567", "kofi1234");

    fireEvent.change(await screen.findByLabelText("Code"), {
      target: { value: "000000" },
    });

    expect(
      await screen.findByText(
        "That code is not right. Check it and try again.",
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Code").value).toBe("");
  });

  it("offers a new code once the timer has run out", async () => {
    signIn.mockResolvedValue({
      data: { expiresAt: soon(300), resendAt: soon(-1), step: "CODE" },
    });
    render(<SignInForm />);
    fill("024 123 4567", "kofi1234");

    fireEvent.click(
      await screen.findByRole("button", { name: "Send the code again" }),
    );

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledTimes(2);
    });
    expect(signIn).toHaveBeenLastCalledWith({
      password: "kofi1234",
      phone: "024 123 4567",
    });
  });
});
