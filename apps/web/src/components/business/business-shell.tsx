"use client";

import { can, type MembershipView, type Permission } from "@omari/core";
import { ChevronDown } from "lucide-react";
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

const TABS: {
  /** The heading it sits under in the menu; the pages of every day have none. */
  group?: "Payments" | "Settings" | "Support";
  href: string;
  label: string;
  permission: Permission;
}[] = [
  { href: "home", label: "Home", permission: "report.view_operational" },
  { href: "sales", label: "Sales", permission: "sale.view_own" },
  { href: "stock", label: "Stock", permission: "stock.view" },
  { href: "products", label: "Products", permission: "business.view" },
  { href: "customers", label: "Customers", permission: "customer.view" },
  { href: "messages", label: "Messages", permission: "campaign.manage" },
  { href: "reports", label: "Reports", permission: "report.view_operational" },
  { href: "expenses", label: "Expenses", permission: "expense.record" },
  {
    group: "Payments",
    href: "payouts",
    label: "Payouts",
    permission: "report.view_financial",
  },
  {
    group: "Payments",
    href: "issues",
    label: "Payment issues",
    permission: "report.view_financial",
  },
  {
    group: "Settings",
    href: "staff",
    label: "Staff",
    permission: "staff.manage",
  },
  {
    group: "Settings",
    href: "branches",
    label: "Branches",
    permission: "business.view",
  },
  {
    group: "Settings",
    href: "devices",
    label: "Phones",
    permission: "device.manage",
  },
  {
    group: "Settings",
    href: "wallet",
    label: "Payout wallet",
    permission: "settings.business",
  },
  {
    group: "Settings",
    href: "plan",
    label: "Plan and billing",
    permission: "subscription.manage",
  },
  {
    group: "Settings",
    href: "tax",
    label: "Tax",
    permission: "settings.business",
  },
  {
    group: "Settings",
    href: "bank-access",
    label: "Bank access",
    permission: "bank.authorise",
  },
  {
    group: "Settings",
    href: "audit",
    label: "Audit trail",
    permission: "audit.view",
  },
  // For everyone who works here.
  {
    group: "Support",
    href: "help",
    label: "Help",
    permission: "business.view",
  },
];

/** The tabs a member may open, for the business's own pages. */
export const tabsFor = (membership: MembershipView) =>
  TABS.filter((tab) => can(membership.role, tab.permission));

/**
 * The frame of one business's pages: its name, and the pages the
 * signed-in member may open. Each page receives the member through
 * `children`.
 *
 * UI-SPEC 2.2: the pages sit in a rail on the left from 1024 px, and
 * behind a menu that names the page being read below that. Nothing here
 * decides what a member may do; the API does.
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
  const tabs = tabsFor(me);
  // A page under another, such as one report, keeps its place marked.
  const isCurrent = (href: string) =>
    pathname === `${base}/${href}` || pathname.startsWith(`${base}/${href}/`);
  const links = (
    <ul className="grid gap-0.5">
      {tabs.map((tab, at) => (
        <li key={tab.href}>
          {tab.group && tabs[at - 1]?.group !== tab.group ? (
            <p className="type-eyebrow px-2 pt-4 pb-1">{tab.group}</p>
          ) : null}
          <Link
            href={`${base}/${tab.href}`}
            aria-current={isCurrent(tab.href) ? "page" : undefined}
            className={cn(
              "type-control flex min-h-11 items-center rounded-control px-2 font-semibold lg:min-h-9",
              isCurrent(tab.href)
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <main className="mx-auto grid w-full max-w-7xl gap-5 px-4 py-6">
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
      <div className="grid gap-5 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
        {/* A page is a new shell, so the menu is shut again on each one. */}
        <details className="group border-b lg:hidden print:hidden">
          <summary className="type-control flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {tabs.find((tab) => isCurrent(tab.href))?.label ?? "Menu"}
            </span>
            <span className="type-help flex flex-none items-center gap-1">
              Menu
              <ChevronDown
                aria-hidden
                className="size-4 group-open:rotate-180"
              />
            </span>
          </summary>
          <nav aria-label={me.name} className="pb-3">
            {links}
          </nav>
        </details>
        <nav
          aria-label={me.name}
          className="hidden content-start self-start lg:sticky lg:top-4 lg:grid lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto print:hidden"
        >
          {links}
        </nav>
        {/* Pages size their tables by the room left beside the rail, not by the window. */}
        <div className="@container/main grid min-w-0 content-start gap-5">
          {children(me)}
        </div>
      </div>
    </main>
  );
}
