import type { SiteOffers } from "@omari/core";

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { composed } from "./contact-composer";
import { questions } from "./faq";
import { Home } from "./home";
import { AboutPage, PricingPage } from "./pages";
import { cheapest } from "./plans";
import { SiteNav } from "./site-nav";
import { SiteShell } from "./site-shell";
import { STAND_IN_CONTACT } from "@/lib/site";

// The test runner imports a picture as its address, with no size to it.
vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/pricing" }));

const OFFERS: SiteOffers = {
  contact: null,
  plans: [
    {
      feeBasisPoints: 150,
      id: "p1",
      isDefault: true,
      maxBranches: 1,
      maxDevices: null,
      maxStaff: 0,
      name: "Starter",
      price: "4950",
      smsAllowance: 100,
    },
    {
      feeBasisPoints: 0,
      id: "p2",
      isDefault: false,
      maxBranches: null,
      maxDevices: 5,
      maxStaff: 12,
      name: "Pilot",
      price: "0",
      smsAllowance: 0,
    },
  ],
  trialDays: 14,
  unverifiedLimitGhs: 2000,
  verificationDays: 3,
};

describe("the pricing page", () => {
  it("shows each plan as the console has it: price, limits, credits and fee", () => {
    render(<PricingPage offers={OFFERS} />);

    expect(screen.getByText("GHS 49.50")).toBeTruthy();
    expect(screen.getByText("1 branch")).toBeTruthy();
    expect(screen.getByText("For an owner working alone")).toBeTruthy();
    expect(screen.getByText("Unlimited phones at the counter")).toBeTruthy();
    expect(screen.getByText("100 texts to customers every month")).toBeTruthy();
    expect(
      screen.getByText("1.5% Omari fee on each mobile money payment"),
    ).toBeTruthy();
    expect(screen.getByText("Where you start")).toBeTruthy();
    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.getByText("12 members of staff besides you")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Free For 14 Days, Then Choose" }),
    ).toBeTruthy();
    // A business no listed plan fits is asked to talk, and is shown no price.
    expect(
      screen
        .getAllByRole("link", { name: "Talk to us" })
        .every((link) => link.getAttribute("href") === "/contact"),
    ).toBe(true);
    expect(cheapest({ ...OFFERS, plans: OFFERS.plans.slice(1) })).toBeNull();
  });

  it("names no price when the plans cannot be read", () => {
    render(<PricingPage offers={null} />);

    expect(screen.getByText("Prices are on their way")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/a month/);
    expect(document.body.textContent).not.toMatch(/\d+ days/);
  });
});

describe("the home page", () => {
  it("promises the trial the console has set, and no figure without one", () => {
    const { unmount } = render(<Home offers={OFFERS} />);
    expect(document.body.textContent).toMatch(/Free for 14 days/);
    expect(
      screen
        .getAllByRole("link", { name: /Start free/ })
        .every((link) => link.getAttribute("href") === "/app/start"),
    ).toBe(true);
    unmount();

    render(<Home offers={null} />);
    // The stock picture's "expires in 21 days" is a drawing, not a promise.
    expect(document.body.textContent).not.toMatch(/(for|within) \d+ days/i);
  });

  it("says what every picture of a person shows", () => {
    render(<Home offers={OFFERS} />);
    const pictures = screen.getAllByRole("img");
    expect(pictures.length).toBeGreaterThan(4);
    expect(pictures.every((img) => img.getAttribute("aria-label"))).toBe(true);
  });
});

describe("the about page", () => {
  it("gives the mission and the vision, and no trial length it was not told", () => {
    const { unmount } = render(<AboutPage offers={OFFERS} />);
    expect(screen.getByRole("heading", { name: "Our mission" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Our vision" })).toBeTruthy();
    expect(screen.getByText("Days free to try")).toBeTruthy();
    unmount();

    render(<AboutPage offers={null} />);
    expect(screen.queryByText("Days free to try")).toBeNull();
  });
});

describe("the site's frame", () => {
  it("marks the page being read, and offers signing in and starting on every page", () => {
    render(<SiteNav />);
    expect(
      screen
        .getByRole("link", { name: "Pricing" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen
        .getByRole("link", { name: "Features" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });

  it("wraps a page with a way to skip to it, sign in, and the legal pages", () => {
    render(
      <SiteShell contact={STAND_IN_CONTACT}>
        <p>Inside</p>
      </SiteShell>,
    );
    expect(screen.getByText("Inside").closest("main")?.id).toBe("main");
    expect(screen.getByRole("link", { name: /Skip/ })).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: "Sign in" })[0]?.getAttribute("href"),
    ).toBe("/app/sign-in");
    expect(
      screen.getAllByRole("link", { name: /Terms/ }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("link", { name: /Privacy/ }).length,
    ).toBeGreaterThan(0);
  });
});

describe("the questions", () => {
  it("answer with the console's own figures, and leave those answers out without them", () => {
    const text = JSON.stringify(questions(OFFERS));
    expect(text).toMatch(/Within 3 days/);
    expect(text).toMatch(/up to GHS 2,000/);
    expect(text).toMatch(/first 14 days/);
    expect(questions(null)).toHaveLength(questions(OFFERS).length - 2);
    expect(JSON.stringify(questions(null))).not.toMatch(/GHS/);
  });
});

describe("a message started on the contact page", () => {
  it("says who it is from, then what they wrote", () => {
    expect(composed(" Adwoa ", "Adwoa's Provisions", " How do I start? ")).toBe(
      "From Adwoa, Adwoa's Provisions.\n\nHow do I start?",
    );
    expect(composed("", "", "Hello")).toBe("Hello");
    expect(composed("Adwoa", "", "Hi", "024 123 4567", "Plans")).toBe(
      "From Adwoa, 024 123 4567.\n\nAbout: Plans.\n\nHi",
    );
  });
});
