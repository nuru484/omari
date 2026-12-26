import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { StartForm } from "./start-form";

const replace = vi.fn();
const requestCode = vi.fn();
const signUp = vi.fn();
const startBusiness = vi.fn();
let me: { data?: { person: { phone: string } }; isLoading: boolean };
let memberships: { data?: { status: string }[]; isLoading: boolean };

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/redux/auth-api", () => ({
  useMeQuery: () => me,
  useRequestSignUpCodeMutation: () => [requestCode, { isLoading: false }],
  useSignUpMutation: () => [signUp, { isLoading: false }],
  useTermsQuery: () => ({
    data: { version: "v7" },
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/redux/business-api", () => ({
  useMembershipsQuery: () => memberships,
  useStartBusinessMutation: () => [startBusiness, { isLoading: false }],
}));

beforeEach(() => {
  vi.clearAllMocks();
  me = { isLoading: false };
  memberships = { isLoading: false };
});

describe("signing up on the web", () => {
  it("asks for a real Ghana number before it texts a code", () => {
    render(<StartForm appUrl={null} />);

    fireEvent.change(screen.getByLabelText("Phone number"), {
      target: { value: "12345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send me the code" }));

    expect(screen.getByText(/Enter a Ghana phone number/)).toBeTruthy();
    expect(requestCode).not.toHaveBeenCalled();
  });

  it("starts from the number typed on the home page", () => {
    render(<StartForm appUrl={null} phone="024 123 4567" />);

    expect(screen.getByLabelText("Phone number")).toHaveProperty(
      "value",
      "024 123 4567",
    );
  });

  it("texts the code, then creates the account with the code and a password that passes the rule", async () => {
    requestCode.mockResolvedValue({
      data: { expiresAt: "", resendAt: new Date().toISOString() },
    });
    signUp.mockResolvedValue({ data: {} });
    render(<StartForm appUrl={null} />);
    fireEvent.change(screen.getByLabelText("Phone number"), {
      target: { value: "024 123 4567" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send me the code" }));
    await screen.findByText("Check your messages");
    expect(requestCode).toHaveBeenCalledWith({
      human: undefined,
      phone: "+233241234567",
    });

    fireEvent.change(screen.getByLabelText("Code"), {
      target: { value: "123456" },
    });
    fireEvent.change(screen.getByLabelText("Choose a password"), {
      target: { value: "short" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));
    expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Choose a password"), {
      target: { value: "adwoa2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));
    await waitFor(() => {
      expect(signUp).toHaveBeenCalledWith({
        code: "123456",
        password: "adwoa2026",
        phone: "+233241234567",
      });
    });
  });

  it("takes a signed-in person with no business straight to the shop, and starts it with the terms in force", async () => {
    me = { data: { person: { phone: "+233241234567" } }, isLoading: false };
    memberships = { data: [], isLoading: false };
    startBusiness.mockResolvedValue({ data: { businessId: "b1" } });
    render(<StartForm appUrl="https://example.test/omari.apk" />);

    fireEvent.click(screen.getByRole("button", { name: "Start selling" }));
    expect(screen.getByText("Enter the name of your business.")).toBeTruthy();
    expect(startBusiness).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Business name"), {
      target: { value: "Adwoa's Provisions" },
    });
    fireEvent.click(screen.getByLabelText("Shop"));
    fireEvent.click(screen.getByLabelText("MTN"));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Start selling" }));

    await screen.findByText("Adwoa's Provisions is open on Omari");
    expect(startBusiness).toHaveBeenCalledWith({
      category: "RETAIL",
      name: "Adwoa's Provisions",
      network: "MTN",
      termsVersion: "v7",
    });
    expect(
      screen.getByRole("link", { name: /Open your dashboard/ }),
    ).toHaveProperty("href", expect.stringContaining("/app/b/b1/home"));
    expect(
      screen.getByRole("link", { name: "Get the Android app" }),
    ).toBeTruthy();
  });

  it("sends someone who already has a business to it", async () => {
    me = { data: { person: { phone: "+233241234567" } }, isLoading: false };
    memberships = { data: [{ status: "DRAFT" }], isLoading: false };
    render(<StartForm appUrl={null} />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/app");
    });
  });
});
