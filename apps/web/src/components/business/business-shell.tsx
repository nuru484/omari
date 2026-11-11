"use client";

import { can, type MembershipView, type Permission } from "@omari/core";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useMembershipsQuery } from "@/redux/business-api";

import { ListState, roleWord } from "./shared";

const STATUS_WORDS: Record<MembershipView["status"], string> = {
  APPROVED: "Approved",
  CLOSED: "Closed",
  DRAFT: "Application not sent",
  IN_REVIEW: "In review",
  NEEDS_INFO: "More information needed",
  REJECTED: "Not approved",
  SUBMITTED: "In review",
  SUSPENDED: "Suspended",
};

/** Whether the owner web has anything to show for a business yet. */
const isOpen = (membership: MembershipView) =>
  membership.status === "APPROVED" || membership.status === "SUSPENDED";

/** UI-SPEC 4.1 item 39: the businesses a person belongs to. */
export function ChooseBusiness() {
  const memberships = useMembershipsQuery();
  return (
    <main className="mx-auto grid w-full max-w-2xl gap-4 px-4 py-6">
      <h1 className="type-page-title">Your businesses</h1>
      <ListState
        error={memberships.error}
        loading={memberships.isLoading}
        onRetry={() => void memberships.refetch()}
        empty={
          memberships.data?.length === 0
            ? "You have no business on Omari yet. Open the Omari app on your phone to apply for one, or to accept an invitation."
            : undefined
        }
      />
      <ul className="grid gap-3">
        {(memberships.data ?? []).map((membership) => (
          <li
            key={membership.businessId}
            className="grid gap-2 rounded-control border bg-card p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
                {membership.name}
              </p>
              <Badge variant={isOpen(membership) ? "success" : "secondary"}>
                {STATUS_WORDS[membership.status]}
              </Badge>
            </div>
            <p className="type-help">{roleWord(membership.role)}</p>
            {isOpen(membership) ? (
              <Link
                href={`/app/b/${membership.businessId}`}
                className="type-body font-semibold text-primary-strong underline underline-offset-4"
              >
                Open {membership.name}
              </Link>
            ) : (
              <p className="type-help">
                Finish or follow the application in the Omari app on your phone.
              </p>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}

const TABS: { href: string; label: string; permission: Permission }[] = [
  { href: "products", label: "Products", permission: "business.view" },
  { href: "stock", label: "Stock", permission: "stock.view" },
  { href: "sales", label: "Sales", permission: "sale.view_own" },
  { href: "reports", label: "Reports", permission: "report.view_operational" },
  { href: "customers", label: "Customers", permission: "customer.view" },
  { href: "messages", label: "Messages", permission: "campaign.manage" },
  { href: "expenses", label: "Expenses", permission: "expense.record" },
  { href: "payouts", label: "Payouts", permission: "report.view_financial" },
  {
    href: "issues",
    label: "Payment issues",
    permission: "report.view_financial",
  },
  { href: "staff", label: "Staff", permission: "staff.manage" },
  { href: "branches", label: "Branches", permission: "business.view" },
  { href: "devices", label: "Phones", permission: "device.manage" },
  { href: "wallet", label: "Wallet", permission: "settings.business" },
  { href: "tax", label: "Tax", permission: "settings.business" },
  { href: "audit", label: "Audit trail", permission: "audit.view" },
];

/** The tabs a member may open, for the business's own pages. */
export const tabsFor = (membership: MembershipView) =>
  TABS.filter((tab) => can(membership.role, tab.permission));

/**
 * The frame of one business's pages: its name, and tabs on routes for what
 * the signed-in member may manage. Each page receives the member through
 * `children`.
 *
 * ponytail: tabs stand in for the left rail of UI-SPEC 2.2, which arrives
 * with the pages it lists (sales, stock, reports), from Phase 2.
 */
export function BusinessShell({
  businessId,
  children,
}: {
  businessId: string;
  children: (me: MembershipView) => ReactNode;
}) {
  const pathname = usePathname();
  const memberships = useMembershipsQuery();
  const me = memberships.data?.find(
    (membership) => membership.businessId === businessId,
  );

  if (!me)
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-6">
        {memberships.data ? (
          <Alert variant="destructive">
            <AlertTitle>We could not find that business</AlertTitle>
            <AlertDescription>
              It may have been closed, or you may no longer work there.{" "}
              <Link href="/app" className="underline underline-offset-4">
                See your businesses
              </Link>
            </AlertDescription>
          </Alert>
        ) : (
          <ListState
            error={memberships.error}
            loading={memberships.isLoading}
            onRetry={() => void memberships.refetch()}
          />
        )}
      </main>
    );

  const base = `/app/b/${businessId}`;
  return (
    <main className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-6">
      <div className="grid gap-1 print:hidden">
        <p className="type-eyebrow">
          <Link href="/app" className="underline underline-offset-4">
            Your businesses
          </Link>
        </p>
        <p className="type-section-title [overflow-wrap:anywhere]">{me.name}</p>
        {me.status === "SUSPENDED" ? (
          <Alert variant="warning">
            <AlertDescription>
              This business is suspended. You can read its records, and nothing
              can be changed. Contact Omari support.
            </AlertDescription>
          </Alert>
        ) : null}
      </div>
      <nav
        aria-label={me.name}
        className="flex flex-wrap gap-x-5 gap-y-2 border-b print:hidden"
      >
        {tabsFor(me).map((tab) => {
          const href = `${base}/${tab.href}`;
          // A page under a tab, such as one report, keeps its tab marked.
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={tab.href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "type-control -mb-px inline-flex min-h-11 items-center border-b-2 px-1 font-semibold",
                current
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {children(me)}
    </main>
  );
}
