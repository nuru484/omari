"use client";

import type { ConsoleSession, OperatorPermission } from "@omari/core";

import {
  ChartColumn,
  ChartNoAxesCombined,
  CreditCard,
  FileText,
  Gauge,
  KeyRound,
  Landmark,
  type LucideIcon,
  MessageSquare,
  Package,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  Store,
  TriangleAlert,
  Users,
  Wallet,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { AppShell } from "@/components/app-shell";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shownError } from "@/lib/api-error";
import {
  useConsoleMeQuery,
  useConsoleSignOutMutation,
} from "@/redux/console-api";

const SIGN_IN = "/console/sign-in";

const SECTIONS: {
  href: string;
  icon: LucideIcon;
  label: string;
  permission: OperatorPermission;
}[] = [
  {
    href: "/console/verification",
    icon: ShieldCheck,
    label: "Verification",
    permission: "verification.review",
  },
  {
    href: "/console/wallets",
    icon: Wallet,
    label: "Wallet changes",
    permission: "wallet.review",
  },
  {
    href: "/console/exceptions",
    icon: TriangleAlert,
    label: "Exceptions",
    permission: "payment.resolve",
  },
  {
    href: "/console/sender-ids",
    icon: MessageSquare,
    label: "Sender names",
    permission: "sender.review",
  },
  {
    href: "/console/businesses",
    icon: Store,
    label: "Businesses",
    permission: "merchant.read",
  },
  {
    href: "/console/pilot",
    icon: Gauge,
    label: "Pilot",
    permission: "merchant.read",
  },
  {
    href: "/console/reports",
    icon: ChartNoAxesCombined,
    label: "Reports",
    permission: "merchant.read",
  },
  {
    href: "/console/reconciliation",
    icon: Scale,
    label: "Reconciliation",
    permission: "payment.reconcile",
  },
  {
    href: "/console/revenue",
    icon: ChartColumn,
    label: "Revenue",
    permission: "payment.reconcile",
  },
  {
    href: "/console/audit",
    icon: ScrollText,
    label: "Audit",
    permission: "audit.read",
  },
  {
    href: "/console/settings",
    icon: Settings,
    label: "Settings",
    permission: "settings.manage",
  },
  {
    href: "/console/plans",
    icon: CreditCard,
    label: "Plans",
    permission: "plan.manage",
  },
  {
    href: "/console/sms-packs",
    icon: Package,
    label: "SMS packs",
    permission: "plan.manage",
  },
  {
    href: "/console/legal",
    icon: FileText,
    label: "Legal",
    permission: "legal.publish",
  },
  {
    href: "/console/operators",
    icon: Users,
    label: "Operators",
    permission: "operator.manage",
  },
  {
    href: "/console/roles",
    icon: KeyRound,
    label: "Roles",
    permission: "operator.manage",
  },
  {
    href: "/console/banks",
    icon: Landmark,
    label: "Banks",
    permission: "bank.manage",
  },
];

/** The sections an operator's role opens, in the order of the console's rail. */
export const sectionsFor = (permissions: readonly OperatorPermission[]) =>
  SECTIONS.filter((section) => permissions.includes(section.permission));

/**
 * The console's frame (UI-SPEC 2.3): the sections an operator's role
 * opens, and who is signed in. It sits in the layout of the console's
 * pages, so it stays while they change.
 */
export function ConsoleFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, isLoading } = useConsoleMeQuery();
  const [signOut, signingOut] = useConsoleSignOutMutation();
  return (
    <AppShell
      home="/console"
      side="Operator console"
      navLabel="Console"
      loading={isLoading}
      items={data ? sectionsFor(data.operator.permissions) : []}
      who={data ? `${data.operator.name}, ${data.operator.role}` : null}
      signingOut={signingOut.isLoading}
      onSignOut={() => {
        void signOut().then(() => {
          router.replace(SIGN_IN);
        });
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
    <div role="status" aria-label="Loading" className="grid gap-3">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-24 w-full" />
    </div>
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
