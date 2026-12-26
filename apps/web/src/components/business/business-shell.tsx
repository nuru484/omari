"use client";

import {
  can,
  localPhone,
  type MembershipView,
  type Permission,
} from "@omari/core";
import {
  Banknote,
  Boxes,
  ChartColumn,
  LayoutDashboard,
  LifeBuoy,
  type LucideIcon,
  Package,
  Settings,
  Store,
  Users,
} from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { AccountBar } from "@/components/signed-in";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useMeQuery, useSignOutMutation } from "@/redux/auth-api";
import { useMembershipsQuery } from "@/redux/business-api";

import { BusinessLogo, ListState, roleWord } from "./shared";

const STATUS_WORDS: Record<MembershipView["status"], string> = {
  APPROVED: "Verified",
  CLOSED: "Closed",
  DRAFT: "Not verified yet",
  IN_REVIEW: "Being verified",
  NEEDS_INFO: "More information needed",
  REJECTED: "Not verified",
  SUBMITTED: "Being verified",
  SUSPENDED: "Suspended",
};

/**
 * Whether the owner web has anything to show for a business: it trades
 * from the day it starts, and its records stay readable after (design 7.2).
 */
const isOpen = (membership: MembershipView) => membership.status !== "CLOSED";

const dueDay = new Intl.DateTimeFormat("en-GH", {
  day: "numeric",
  month: "long",
  weekday: "long",
});

/**
 * What a member is told above every page about where the business stands
 * with Omari; null when all is well.
 */
export function standingNotice(me: MembershipView): null | string {
  if (me.standing === "SUSPENDED")
    return "This business is suspended. You can read its records, and nothing can be changed. Contact Omari support.";
  if (me.standing === "REJECTED")
    return "Omari could not verify this business, so it cannot sell. You can still read and export its records.";
  if (me.standing === "VERIFY")
    return "Selling is paused until the verification details are sent. The owner sends them from the Omari app on their phone, and selling opens again at once.";
  if (me.role !== "OWNER") return null;
  if (me.status === "NEEDS_INFO")
    return "Omari needs a little more from you to verify this business. Open the Omari app on your phone to see what.";
  if (me.status === "DRAFT")
    return `Send your verification details by ${dueDay.format(new Date(me.verificationDueAt))} to keep selling. Open the Omari app on your phone and choose Verify.`;
  return null;
}

/** UI-SPEC 4.1 item 39: the businesses a person belongs to. */
export function ChooseBusiness() {
  const memberships = useMembershipsQuery();
  return (
    <>
      <AccountBar />
      <main className="page-enter mx-auto grid w-full max-w-2xl gap-4 px-4 py-8">
        <h1 className="type-page-title">Your businesses</h1>
        <ListState
          error={memberships.error}
          loading={memberships.isLoading}
          onRetry={() => void memberships.refetch()}
          empty={
            memberships.data?.length === 0
              ? "You have no business on Omari yet. Start one here, or open the Omari app on your phone to accept an invitation."
              : undefined
          }
        />
        {memberships.data?.length === 0 ? (
          <ButtonLink href="/app/start" className="justify-self-start">
            Start a business
          </ButtonLink>
        ) : null}
        <ul className="grid gap-3">
          {(memberships.data ?? []).map((membership) => (
            <li
              key={membership.businessId}
              className="grid gap-2 rounded-surface border bg-card p-4 transition-surface hover:border-border-strong"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
                  {membership.name}
                </p>
                <Badge
                  variant={
                    membership.status === "APPROVED" ? "success" : "secondary"
                  }
                >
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
                <p className="type-help">This business is closed.</p>
              )}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}

interface MenuPage {
  href: string;
  label: string;
  permission: Permission;
}

/** The menu's headings, each with an icon in its own colour and its pages. */
const MENU: {
  colour: string;
  icon: LucideIcon;
  label: string;
  pages: readonly MenuPage[];
}[] = [
  {
    colour: "#d08700",
    icon: LayoutDashboard,
    label: "Home",
    pages: [
      { href: "home", label: "Home", permission: "report.view_operational" },
    ],
  },
  {
    colour: "#2e9e4f",
    icon: ChartColumn,
    label: "Sales and reports",
    pages: [
      { href: "sales", label: "Sales", permission: "sale.view_own" },
      {
        href: "sales/attention",
        label: "Needs attention",
        permission: "sale.approve_override",
      },
      {
        href: "reports",
        label: "Reports",
        permission: "report.view_operational",
      },
    ],
  },
  {
    colour: "#d81b60",
    icon: Package,
    label: "Items",
    pages: [
      { href: "products", label: "Products", permission: "business.view" },
      {
        href: "products/categories",
        label: "Categories",
        permission: "business.view",
      },
      { href: "recipes", label: "Recipes", permission: "catalogue.manage" },
    ],
  },
  {
    colour: "#1e88e5",
    icon: Boxes,
    label: "Stock",
    pages: [
      { href: "stock", label: "Stock levels", permission: "stock.view" },
      { href: "stock/receipts", label: "Receipts", permission: "stock.view" },
      {
        href: "stock/transfers",
        label: "Transfers",
        permission: "stock.view",
      },
      {
        href: "stock/stocktakes",
        label: "Stocktakes",
        permission: "stock.view",
      },
      { href: "stock/expiry", label: "Expiry", permission: "stock.view" },
      { href: "stock/movements", label: "Movements", permission: "stock.view" },
    ],
  },
  {
    colour: "#7a6ff0",
    icon: Users,
    label: "Customers",
    pages: [
      { href: "customers", label: "Customers", permission: "customer.view" },
      {
        href: "customers/credit-book",
        label: "Credit book",
        permission: "customer.view",
      },
      { href: "messages", label: "Messages", permission: "campaign.manage" },
      { href: "texts", label: "Buy texts", permission: "sms_credits.buy" },
    ],
  },
  {
    colour: "#a1724e",
    icon: Banknote,
    label: "Money",
    pages: [
      { href: "expenses", label: "Expenses", permission: "expense.record" },
      {
        href: "payouts",
        label: "Payouts",
        permission: "report.view_financial",
      },
      {
        href: "issues",
        label: "Payment issues",
        permission: "report.view_financial",
      },
      {
        href: "wallet",
        label: "Payout wallet",
        permission: "settings.business",
      },
    ],
  },
  {
    colour: "#00968a",
    icon: Store,
    label: "Team and branches",
    pages: [
      { href: "staff", label: "Staff", permission: "staff.manage" },
      { href: "branches", label: "Branches", permission: "business.view" },
      { href: "devices", label: "Phones", permission: "device.manage" },
    ],
  },
  {
    colour: "#78909c",
    icon: Settings,
    label: "Settings",
    pages: [
      {
        href: "plan",
        label: "Plan and billing",
        permission: "subscription.manage",
      },
      { href: "branding", label: "Branding", permission: "settings.business" },
      { href: "tax", label: "Tax", permission: "settings.business" },
      {
        href: "phone-app",
        label: "Phone app",
        permission: "settings.business",
      },
      { href: "audit", label: "Audit trail", permission: "audit.view" },
      { href: "profile", label: "Profile", permission: "business.view" },
    ],
  },
  {
    colour: "#0a93d1",
    icon: LifeBuoy,
    label: "Support",
    pages: [{ href: "help", label: "Support", permission: "business.view" }],
  },
];

/** The headings a member may open, each holding only the pages their role may. */
export const menuFor = (membership: Pick<MembershipView, "role">) =>
  MENU.map((group) => ({
    ...group,
    pages: group.pages.filter((page) => can(membership.role, page.permission)),
  })).filter((group) => group.pages.length > 0);

/** The pages a member may open, in the menu's order. */
export const tabsFor = (membership: MembershipView) =>
  menuFor(membership).flatMap((group) => group.pages);

/**
 * The frame of one business's pages (UI-SPEC 2.2): its name, the pages the
 * signed-in member may open, and who is signed in. It sits in the layout
 * of a business's pages, so it stays while they change.
 */
export function BusinessFrame({
  businessId,
  children,
}: {
  businessId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const memberships = useMembershipsQuery();
  const person = useMeQuery().data?.person;
  const [signOut, signingOut] = useSignOutMutation();
  const me = memberships.data?.find(
    (membership) => membership.businessId === businessId,
  );
  const base = `/app/b/${businessId}`;
  const notice = me ? standingNotice(me) : null;
  return (
    <AppShell
      home={me ? base : "/app"}
      navLabel={me?.name ?? "Omari"}
      {...(me
        ? {
            notices: {
              api: `/businesses/${businessId}`,
              list: `${base}/notifications`,
              pages: base,
            },
            owner: me.name,
          }
        : {})}
      loading={memberships.isLoading}
      groups={(me ? menuFor(me) : []).map(({ pages, ...group }) => ({
        ...group,
        items: pages.map((page) => ({
          href: `${base}/${page.href}`,
          label: page.label,
        })),
      }))}
      account={
        me
          ? [
              { href: `${base}/profile`, label: "Profile" },
              { href: "/app", label: "Your businesses" },
            ]
          : []
      }
      context={
        me ? (
          <div className="flex min-w-0 items-center gap-3">
            <BusinessLogo
              brand={me.brand}
              name={me.name}
              className="size-11 text-lg"
            />
            <div className="grid min-w-0 gap-0.5">
              <p
                title={me.name}
                className="type-body line-clamp-2 font-semibold [overflow-wrap:anywhere]"
              >
                {me.name}
              </p>
              <p className="type-help">
                {roleWord(me.role)}.{" "}
                <Link href="/app" className="underline underline-offset-4">
                  Switch business
                </Link>
              </p>
            </div>
          </div>
        ) : undefined
      }
      notice={
        notice ? (
          <Alert variant="warning" className="print:hidden">
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        ) : undefined
      }
      who={
        person ? `Signed in as ${me?.myName ?? localPhone(person.phone)}` : null
      }
      signingOut={signingOut.isLoading}
      onSignOut={async () => {
        await signOut();
        router.replace("/app/sign-in");
      }}
    >
      {children}
    </AppShell>
  );
}

/**
 * One page of a business: it waits for the signed-in member, says when the
 * business cannot be found, and hands the member to the page through
 * `children`. The frame around it is `BusinessFrame`.
 */
export function BusinessShell({
  businessId,
  children,
}: {
  businessId: string;
  children: (me: MembershipView) => ReactNode;
}) {
  const memberships = useMembershipsQuery();
  const me = memberships.data?.find(
    (membership) => membership.businessId === businessId,
  );
  if (me) return children(me);
  return memberships.data ? (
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
  );
}
