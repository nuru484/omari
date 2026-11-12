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
  CreditCard,
  HandCoins,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  type LucideIcon,
  MessageSquare,
  Package,
  Percent,
  Receipt,
  ScrollText,
  Smartphone,
  Store,
  TriangleAlert,
  UserCog,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { AccountBar } from "@/components/signed-in";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useMeQuery, useSignOutMutation } from "@/redux/auth-api";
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
              ? "You have no business on Omari yet. Open the Omari app on your phone to apply for one, or to accept an invitation."
              : undefined
          }
        />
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
                  Finish or follow the application in the Omari app on your
                  phone.
                </p>
              )}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}

const TABS: {
  /** The heading it sits under in the menu; the pages of every day have none. */
  group?: "Payments" | "Settings" | "Support";
  href: string;
  icon: LucideIcon;
  label: string;
  permission: Permission;
}[] = [
  {
    href: "home",
    icon: LayoutDashboard,
    label: "Home",
    permission: "report.view_operational",
  },
  { href: "sales", icon: Receipt, label: "Sales", permission: "sale.view_own" },
  { href: "stock", icon: Boxes, label: "Stock", permission: "stock.view" },
  {
    href: "products",
    icon: Package,
    label: "Products",
    permission: "business.view",
  },
  {
    href: "customers",
    icon: Users,
    label: "Customers",
    permission: "customer.view",
  },
  {
    href: "messages",
    icon: MessageSquare,
    label: "Messages",
    permission: "campaign.manage",
  },
  {
    href: "reports",
    icon: ChartColumn,
    label: "Reports",
    permission: "report.view_operational",
  },
  {
    href: "expenses",
    icon: HandCoins,
    label: "Expenses",
    permission: "expense.record",
  },
  {
    group: "Payments",
    href: "payouts",
    icon: Banknote,
    label: "Payouts",
    permission: "report.view_financial",
  },
  {
    group: "Payments",
    href: "issues",
    icon: TriangleAlert,
    label: "Payment issues",
    permission: "report.view_financial",
  },
  {
    group: "Settings",
    href: "staff",
    icon: UserCog,
    label: "Staff",
    permission: "staff.manage",
  },
  {
    group: "Settings",
    href: "branches",
    icon: Store,
    label: "Branches",
    permission: "business.view",
  },
  {
    group: "Settings",
    href: "devices",
    icon: Smartphone,
    label: "Phones",
    permission: "device.manage",
  },
  {
    group: "Settings",
    href: "wallet",
    icon: Wallet,
    label: "Payout wallet",
    permission: "settings.business",
  },
  {
    group: "Settings",
    href: "plan",
    icon: CreditCard,
    label: "Plan and billing",
    permission: "subscription.manage",
  },
  {
    group: "Settings",
    href: "tax",
    icon: Percent,
    label: "Tax",
    permission: "settings.business",
  },
  {
    group: "Settings",
    href: "bank-access",
    icon: Landmark,
    label: "Bank access",
    permission: "bank.authorise",
  },
  {
    group: "Settings",
    href: "audit",
    icon: ScrollText,
    label: "Audit trail",
    permission: "audit.view",
  },
  // For everyone who works here.
  {
    group: "Support",
    href: "help",
    icon: LifeBuoy,
    label: "Help",
    permission: "business.view",
  },
];

/** The tabs a member may open, for the business's own pages. */
export const tabsFor = (membership: MembershipView) =>
  TABS.filter((tab) => can(membership.role, tab.permission));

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
  return (
    <AppShell
      home={me ? base : "/app"}
      navLabel={me?.name ?? "Omari"}
      loading={memberships.isLoading}
      items={(me ? tabsFor(me) : []).map((tab) => ({
        ...(tab.group ? { group: tab.group } : {}),
        href: `${base}/${tab.href}`,
        icon: tab.icon,
        label: tab.label,
      }))}
      context={
        me ? (
          <>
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
          </>
        ) : undefined
      }
      notice={
        me?.status === "SUSPENDED" ? (
          <Alert variant="warning" className="print:hidden">
            <AlertDescription>
              This business is suspended. You can read its records, and nothing
              can be changed. Contact Omari support.
            </AlertDescription>
          </Alert>
        ) : undefined
      }
      who={person ? `Signed in as ${localPhone(person.phone)}` : null}
      signingOut={signingOut.isLoading}
      onSignOut={() => {
        void signOut().then(() => {
          router.replace("/app/sign-in");
        });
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
