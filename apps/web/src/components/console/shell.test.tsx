import { OPERATOR_PERMISSIONS } from "@omari/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PERMISSION_GROUPS } from "./operators";
import { age, Pager } from "./shared";
import { sectionsFor } from "./shell";

const labels = (...permissions: Parameters<typeof sectionsFor>[0]) =>
  sectionsFor(permissions).map((section) => section.label);

describe("the console's sections", () => {
  it("open only what the operator's role allows, in the rail's order", () => {
    expect(labels("audit.read", "verification.review")).toEqual([
      "Verification",
      "Audit",
      "Profile",
    ]);
    expect(labels("operator.manage")).toEqual([
      "Operators",
      "Roles",
      "Profile",
    ]);
    expect(labels("wallet.review", "merchant.read")).toEqual([
      "Wallet changes",
      "Support",
      "Businesses",
      "Pilot",
      "Reports",
      "Profile",
    ]);
    expect(labels("payment.reconcile", "audit.read", "merchant.read")).toEqual([
      "Support",
      "Businesses",
      "Pilot",
      "Reports",
      "Reconciliation",
      "Revenue",
      "Audit",
      "Profile",
    ]);
    // The queues come first: what waits for a person.
    expect(
      labels("payment.resolve", "wallet.review", "verification.review"),
    ).toEqual(["Verification", "Wallet changes", "Exceptions", "Profile"]);
    expect(labels("legal.publish", "settings.manage")).toEqual([
      "Payment accounts",
      "Announcements",
      "SMS fees",
      "Plans and sign-up",
      "Payments",
      "Text limits",
      "Sign-in and safety",
      "How long to keep",
      "Reconciliation",
      "Website",
      "Legal",
      "Profile",
    ]);
  });

  it("always hold Profile, an operator's own record", () => {
    expect(labels("refund.initiate")).toEqual(["Profile"]);
    expect(labels("plan.manage")).toEqual([
      "Fees",
      "Plans",
      "SMS credit and usage",
      "SMS packs",
      "Profile",
    ]);
  });
});

describe("how long an application has waited", () => {
  const now = Date.parse("2026-11-10T12:00:00Z");
  it.each([
    ["2026-11-10T11:59:10Z", "0 minutes"],
    ["2026-11-10T11:59:00Z", "1 minute"],
    ["2026-11-10T10:01:00Z", "119 minutes"],
    ["2026-11-10T10:00:00Z", "2 hours"],
    ["2026-11-08T12:01:00Z", "47 hours"],
    ["2026-11-08T12:00:00Z", "2 days"],
    ["2026-11-11T12:00:00Z", "0 minutes"],
  ])("%s reads %s", (iso, words) => {
    expect(age(iso, now)).toBe(words);
  });
});

describe("the way through a paged list", () => {
  const words = { first: "Back to the first", more: "More" };
  const pager = (
    after: string | undefined,
    next: null | string,
    shown = 10,
  ) => {
    const onPage = vi.fn();
    const view = render(
      <Pager
        after={after}
        busy={false}
        next={next}
        shown={shown}
        words={words}
        onPage={onPage}
      />,
    );
    return { onPage, view };
  };

  it("draws nothing for a list that fits one page", () => {
    expect(pager(undefined, null).view.container.innerHTML).toBe("");
  });

  it("goes on from the cursor the API gave, and back to the first", () => {
    const { onPage } = pager("page-2", "page-3");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(onPage).toHaveBeenLastCalledWith("page-3");
    fireEvent.click(screen.getByRole("button", { name: "Back to the first" }));
    expect(onPage).toHaveBeenLastCalledWith(undefined);
  });

  it("lets a long page be made shorter, and says how long it is", () => {
    pager(undefined, null, 11);
    expect(screen.getByLabelText("Rows a page").textContent).toContain("25");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "More" }).disabled,
    ).toBe(true);
  });
});

describe("what a role opens", () => {
  it("names every permission once", () => {
    expect(
      PERMISSION_GROUPS.flatMap((group) =>
        group.permissions.map(([permission]) => permission),
      ).sort(),
    ).toEqual([...OPERATOR_PERMISSIONS].sort());
  });
});
