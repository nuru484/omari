"use client";

import {
  type Access,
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
  QrCode,
  Store,
  Users,
} from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { AppShell } from "@/components/app-shell";
import { AccountBar } from "@/components/signed-in";
import { PageSkeleton } from "@/components/page-skeletons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useMeQuery, useSignOutMutation } from "@/redux/auth-api";
import { useMembershipsQuery } from "@/redux/business-api";

import {
  businessToOpen,
  BusinessSwitcher,
  rememberBusiness,
} from "./business-switcher";
import { ListState, roleWord } from "./shared";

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

/**
 * Where signing in lands: straight in the business last opened, which is
 * changed from the menu there. Only someone with none is kept here.
 */
export function ChooseBusiness() {
  const router = useRouter();
  const memberships = useMembershipsQuery();
  const { data } = memberships;
  const next = data ? businessToOpen(data)?.businessId : undefined;
  useEffect(() => {
    if (next) router.replace(`/app/b/${next}`);
  }, [next, router]);
  if (!data || next)
    return (
      // The frame the business opens in, so it is only filled, never swapped.
      <AppShell
        home="/app"
        navLabel="Omari"
        loading
        groups={[]}
        who={null}
        signingOut={false}
        onSignOut={() => Promise.resolve()}
      >
        <ListState
          error={memberships.error}
          loading
          onRetry={() => void memberships.refetch()}
          skeleton={<PageSkeleton side="business" />}
        />
      </AppShell>
    );
  return (
    <>
      <AccountBar />
      <main className="page-enter mx-auto grid w-full max-w-2xl gap-4 px-4 py-8">
        <h1 className="type-page-title">Your businesses</h1>
        <p className="type-body text-muted-foreground">
          {data.length === 0
            ? "You have no business on Omari yet. Start one here, or open the Omari app on your phone to accept an invitation."
            : "The businesses you worked in are closed. You can start a new one."}
        </p>
        <ButtonLink href="/app/start" className="justify-self-start">
          Start a business
        </ButtonLink>
        {data.length > 0 ? (
          <ul className="grid gap-3">
            {data.map((membership) => (
              <li key={membership.businessId} className="list-line grid gap-1">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {membership.name}
                </p>
                <p className="type-help">
                  {roleWord(membership.role)}. Closed.
                </p>
              </li>
            ))}
          </ul>
        ) : null}
      </main>
    </>
  );
}

interface MenuPage {
  /** Another page that this one's tabs lead to: it has no line of its own beside this one. */
  also?: string;
  href: string;
  label: string;
  permission: Permission;
}

/** The menu's headings, each with an icon in its own colour and its pages. */
const MENU: {
  icon: LucideIcon;
  label: string;
  pages: readonly MenuPage[];
}[] = [
  {
    icon: LayoutDashboard,
    label: "Home",
    pages: [
      { href: "home", label: "Home", permission: "report.view_operational" },
    ],
  },
  {
    icon: QrCode,
    label: "Shop QR",
    pages: [
      {
        href: "shop-qr",
        label: "Shop QR",
        permission: "sale.collect_digital",
      },
    ],
  },
  {
    icon: ChartColumn,
    label: "Sales and reports",
    pages: [
      { href: "sales/new", label: "Sell", permission: "sale.create" },
      { href: "sales", label: "Sales", permission: "sale.view_own" },
      {
        also: "issues",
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
    icon: Boxes,
    label: "Stock",
    pages: [
      { href: "stock", label: "Stock levels", permission: "stock.view" },
      { href: "stock/receipts", label: "Receipts", permission: "stock.view" },
      { href: "suppliers", label: "Suppliers", permission: "stock.view" },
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
    icon: Users,
    label: "Customers",
    pages: [
      { href: "customers", label: "Customers", permission: "customer.view" },
      {
        href: "invoices",
        label: "Customer invoices",
        permission: "invoice.manage",
      },
      {
        href: "customers/credit-book",
        label: "Credit book",
        permission: "customer.view",
      },
      { href: "messages", label: "Messages", permission: "campaign.manage" },
      { href: "texts", label: "SMS balance", permission: "sms_credits.buy" },
    ],
  },
  {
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
        // Its own line only for a role that may not open the page it is a tab of.
        label: "Needs attention",
        permission: "report.view_financial",
      },
      {
        href: "wallet",
        label: "Payout wallet",
        permission: "settlement.manage",
      },
      {
        href: "payment-account",
        label: "Payment account",
        permission: "settlement.manage",
      },
    ],
  },
  {
    icon: Store,
    label: "Team and branches",
    pages: [
      { href: "staff", label: "Staff", permission: "staff.manage" },
      { href: "roles", label: "Roles", permission: "access.manage" },
      { href: "branches", label: "Branches", permission: "business.view" },
    ],
  },
  {
    icon: LifeBuoy,
    label: "Support",
    pages: [{ href: "help", label: "Support", permission: "business.view" }],
  },
];

/** The settings, which open as tabs from a person's own menu. */
const SETTINGS: readonly MenuPage[] = [
  { href: "branding", label: "Branding", permission: "settings.business" },
  { href: "sms", label: "Text messages", permission: "campaign.manage" },
  { href: "tax", label: "Tax", permission: "settings.business" },
  { href: "phone-app", label: "Features", permission: "settings.business" },
  {
    href: "plan",
    label: "Plan and billing",
    permission: "subscription.manage",
  },
  { href: "audit", label: "Audit trail", permission: "audit.view" },
];

export const settingsFor = (membership: Access) =>
  SETTINGS.filter((page) => can(membership, page.permission));

/** The headings a member may open, each holding only the pages their role may. */
export const menuFor = (
  membership: Access & Pick<MembershipView, "madeToOrder">,
) => {
  const tabs = MENU.flatMap(({ pages }) => pages).flatMap((page) =>
    page.also && can(membership, page.permission) ? page.also : [],
  );
  return MENU.map((group) => ({
    ...group,
    pages: group.pages.filter(
      (page) =>
        can(membership, page.permission) &&
        !tabs.includes(page.href) &&
        // Only a shop that makes things to order has recipes.
        (page.href !== "recipes" || membership.madeToOrder),
    ),
  })).filter((group) => group.pages.length > 0);
};

/** What the page at an address is called, before it is known who may open it. */
const titleAt = (page: string): string | undefined => {
  if (page.startsWith("notifications")) return "Notifications";
  if (page.startsWith("profile")) return "Profile";
  if (SETTINGS.some(({ href }) => page.startsWith(href))) return "Settings";
  return MENU.flatMap(({ pages }) => pages)
    .filter(({ href }) => page === href || page.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.label;
};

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
  const found = me !== undefined;
  useEffect(() => {
    if (found) rememberBusiness(businessId);
  }, [businessId, found]);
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
      title={titleAt(usePathname().slice(base.length + 1))}
      groups={(me ? menuFor(me) : []).map(({ pages, ...group }) => ({
        ...group,
        items: pages.map((page) => ({
          href: `${base}/${page.href}`,
          label: page.label,
          ...(page.also ? { also: `${base}/${page.also}` } : {}),
        })),
      }))}
      account={me ? [{ href: `${base}/profile`, label: "Profile" }] : []}
      settings={(me ? settingsFor(me) : []).map(({ href, label }) => ({
        href: `${base}/${href}`,
        label,
      }))}
      {...(me
        ? { face: { name: me.myName ?? "", photoUrl: me.myPhotoUrl } }
        : {})}
      context={
        me ? (
          <BusinessSwitcher businesses={memberships.data ?? []} me={me} />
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
      skeleton={<PageSkeleton side="business" />}
    />
  );
}
