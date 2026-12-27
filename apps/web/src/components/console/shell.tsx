"use client";

import type {
  ConsoleSession,
  ConsoleWaiting,
  OperatorPermission,
} from "@omari/core";

import {
  ChartColumn,
  CreditCard,
  type LucideIcon,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { AppShell } from "@/components/app-shell";
import { SETTING_GROUPS } from "@/components/console/platform";
import { PageSkeleton } from "@/components/page-skeletons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { shownError } from "@/lib/api-error";
import {
  useConsoleMeQuery,
  useConsoleSignOutMutation,
  useWaitingQuery,
} from "@/redux/console-api";

const SIGN_IN = "/console/sign-in";
const PROFILE = "/console/profile";

interface Section {
  href: string;
  label: string;
  /** None: every operator has it, for their own record. */
  permission: null | OperatorPermission;
}

/** The menu's headings. The queues come first: what waits for a person. */
const MENU: {
  icon: LucideIcon;
  label: string;
  pages: readonly Section[];
}[] = [
  {
    icon: ShieldCheck,
    label: "Waiting on us",
    pages: [
      {
        href: "/console/verification",
        label: "Verification",
        permission: "verification.review",
      },
      {
        href: "/console/wallets",
        label: "Wallet changes",
        permission: "wallet.review",
      },
      {
        href: "/console/support",
        label: "Support",
        permission: "merchant.read",
      },
      {
        href: "/console/exceptions",
        label: "Exceptions",
        permission: "payment.resolve",
      },
      {
        href: "/console/sender-ids",
        label: "Sender names",
        permission: "sender.review",
      },
    ],
  },
  {
    icon: Store,
    label: "Businesses",
    pages: [
      {
        href: "/console/businesses",
        label: "Businesses",
        permission: "merchant.read",
      },
      {
        href: "/console/payment-accounts",
        label: "Payment accounts",
        permission: "settings.manage",
      },
      { href: "/console/pilot", label: "Pilot", permission: "merchant.read" },
      {
        href: "/console/announcements",
        label: "Announcements",
        permission: "settings.manage",
      },
    ],
  },
  {
    icon: ChartColumn,
    label: "Reports",
    pages: [
      {
        href: "/console/reports",
        label: "Reports",
        permission: "merchant.read",
      },
      {
        href: "/console/reconciliation",
        label: "Reconciliation",
        permission: "payment.reconcile",
      },
      {
        href: "/console/revenue",
        label: "Revenue",
        permission: "payment.reconcile",
      },
    ],
  },
  {
    icon: CreditCard,
    label: "Pricing",
    pages: [
      { href: "/console/pricing", label: "Fees", permission: "plan.manage" },
      { href: "/console/plans", label: "Plans", permission: "plan.manage" },
      {
        href: "/console/texts",
        label: "SMS credit and usage",
        permission: "plan.manage",
      },
      {
        href: "/console/sms-packs",
        label: "SMS packs",
        permission: "plan.manage",
      },
    ],
  },
  {
    icon: Users,
    label: "Operators",
    pages: [
      {
        href: "/console/operators",
        label: "Operators",
        permission: "operator.manage",
      },
      { href: "/console/roles", label: "Roles", permission: "operator.manage" },
    ],
  },
];

/** The console's settings, which open as tabs from an operator's own menu. */
const SETTINGS: readonly Section[] = [
  ...SETTING_GROUPS.map(({ label, slug }) => ({
    href: `/console/settings/${slug}`,
    label,
    permission: "settings.manage" as const,
  })),
  {
    href: "/console/website",
    label: "Website",
    permission: "settings.manage",
  },
  { href: "/console/legal", label: "Legal", permission: "legal.publish" },
  { href: "/console/audit", label: "Audit", permission: "audit.read" },
];

export const consoleSettingsFor = (
  permissions: readonly OperatorPermission[],
) =>
  SETTINGS.filter(
    ({ permission }) => permission === null || permissions.includes(permission),
  );

/** The headings an operator's role opens, each holding only its pages they may read. */
export const consoleMenuFor = (permissions: readonly OperatorPermission[]) =>
  MENU.map((group) => ({
    ...group,
    pages: group.pages.filter(
      ({ permission }) =>
        permission === null || permissions.includes(permission),
    ),
  })).filter((group) => group.pages.length > 0);

/** The sections an operator's role opens, in the order of the console's menu; their own record last. */
export const sectionsFor = (permissions: readonly OperatorPermission[]) => [
  ...consoleMenuFor(permissions).flatMap((group) => group.pages),
  ...consoleSettingsFor(permissions),
  { href: PROFILE, label: "Profile", permission: null },
];

/** What the page at an address is called, before it is known who may open it. */
const titleAt = (path: string): string | undefined => {
  if (path.startsWith("/console/notifications")) return "Notifications";
  if (path.startsWith(PROFILE)) return "Profile";
  if (SETTINGS.some(({ href }) => path.startsWith(href))) return "Settings";
  return MENU.flatMap(({ pages }) => pages)
    .filter(({ href }) => path === href || path.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.label;
};

/**
 * The console's frame (UI-SPEC 2.3): the sections an operator's role
 * opens, and who is signed in. It sits in the layout of the console's
 * pages, so it stays while they change.
 */
export function ConsoleFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, isLoading } = useConsoleMeQuery();
  const [signOut, signingOut] = useConsoleSignOutMutation();
  const { data: waiting } = useWaitingQuery(undefined, { skip: !data });
  return (
    <AppShell
      home="/console"
      side="Operator console"
      navLabel="Console"
      loading={isLoading}
      title={titleAt(usePathname())}
      groups={(data ? consoleMenuFor(data.operator.permissions) : []).map(
        ({ pages, ...group }) => ({
          ...group,
          items: pages.map((page) => {
            const count =
              waiting?.[page.href.split("/").at(-1) as keyof ConsoleWaiting];
            return { ...page, ...(count ? { count } : {}) };
          }),
        }),
      )}
      account={[{ href: PROFILE, label: "Profile" }]}
      settings={data ? consoleSettingsFor(data.operator.permissions) : []}
      {...(data
        ? {
            face: {
              name: data.operator.name,
              photoUrl: data.operator.photoUrl,
            },
            notices: {
              api: "/console",
              list: "/console/notifications",
              pages: "/console",
            },
          }
        : {})}
      who={data ? `${data.operator.name}, ${data.operator.role}` : null}
      signingOut={signingOut.isLoading}
      onSignOut={async () => {
        await signOut();
        router.replace(SIGN_IN);
      }}
    >
      {children}
    </AppShell>
  );
}

/**
 * One page of the console behind its sign-in. Only the API's own refusal
 * sends an operator to sign in; a failed connection says so and offers
 * another try. The API enforces every permission; this only decides what
 * to draw. The frame around it is `ConsoleFrame`.
 */
export function ConsoleGate({
  children,
}: {
  children: (session: ConsoleSession) => ReactNode;
}) {
  const router = useRouter();
  const { data, error, isFetching, refetch } = useConsoleMeQuery();
  const refused =
    error !== undefined && "status" in error && error.status === 401;
  useEffect(() => {
    if (refused) router.replace(SIGN_IN);
  }, [refused, router]);

  if (data) return children(data);
  return error && !refused ? (
    <Alert variant="destructive">
      <AlertTitle>We could not check who is signed in</AlertTitle>
      <AlertDescription>{shownError(error).message}</AlertDescription>
      <Button
        variant="outline"
        size="sm"
        className="mt-3"
        disabled={isFetching}
        onClick={() => {
          void refetch();
        }}
      >
        Try again
      </Button>
    </Alert>
  ) : (
    <PageSkeleton side="console" />
  );
}

/** The console's own address opens the first section the operator's role allows. */
export function ConsoleHome() {
  const router = useRouter();
  return (
    <ConsoleGate>
      {(session) => (
        <Opens
          href={sectionsFor(session.operator.permissions)[0]?.href}
          go={(href) => {
            router.replace(href);
          }}
        />
      )}
    </ConsoleGate>
  );
}

function Opens({
  go,
  href,
}: {
  go: (href: string) => void;
  href: string | undefined;
}) {
  useEffect(() => {
    if (href) go(href);
  }, [go, href]);
  return href ? null : (
    <p className="type-help">
      Your role opens nothing in the console yet. Ask an administrator.
    </p>
  );
}
