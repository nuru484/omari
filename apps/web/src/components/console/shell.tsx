"use client";

import type { ConsoleSession, OperatorPermission } from "@omari/core";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shownError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import {
  useConsoleMeQuery,
  useConsoleSignOutMutation,
} from "@/redux/console-api";

const SIGN_IN = "/console/sign-in";

const SECTIONS: {
  href: string;
  label: string;
  permission: OperatorPermission;
}[] = [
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
    href: "/console/exceptions",
    label: "Exceptions",
    permission: "payment.resolve",
  },
  {
    href: "/console/sender-ids",
    label: "Sender names",
    permission: "sender.review",
  },
  {
    href: "/console/businesses",
    label: "Businesses",
    permission: "merchant.read",
  },
  {
    href: "/console/pilot",
    label: "Pilot",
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
  { href: "/console/audit", label: "Audit", permission: "audit.read" },
  {
    href: "/console/settings",
    label: "Settings",
    permission: "settings.manage",
  },
  { href: "/console/plans", label: "Plans", permission: "plan.manage" },
  { href: "/console/sms-packs", label: "SMS packs", permission: "plan.manage" },
  { href: "/console/legal", label: "Legal", permission: "legal.publish" },
  {
    href: "/console/operators",
    label: "Operators",
    permission: "operator.manage",
  },
  { href: "/console/roles", label: "Roles", permission: "operator.manage" },
];

/** The sections an operator's role opens, in the order of the console's rail. */
export const sectionsFor = (permissions: readonly OperatorPermission[]) =>
  SECTIONS.filter((section) => permissions.includes(section.permission));

/**
 * The console behind its sign-in: who is signed in, the sections their role
 * opens, and the page. Only the API's own refusal sends an operator to sign
 * in; a failed connection says so and offers another try. The API enforces
 * every permission; this only decides what to draw.
 *
 * ponytail: sections sit in a bar that wraps, in place of the left rail of
 * UI-SPEC 2.3, until the console has enough of them to need one (Phase 4).
 */
export function ConsoleGate({
  children,
}: {
  children: (session: ConsoleSession) => ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isFetching, refetch } = useConsoleMeQuery();
  const [signOut, signingOut] = useConsoleSignOutMutation();
  const refused =
    error !== undefined && "status" in error && error.status === 401;
  useEffect(() => {
    if (refused) router.replace(SIGN_IN);
  }, [refused, router]);

  if (!data)
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-6">
        {error && !refused ? (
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
        )}
      </main>
    );

  const sections = sectionsFor(data.operator.permissions);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b bg-card px-4 py-1.5">
        <nav aria-label="Console" className="flex flex-wrap gap-x-4">
          {sections.map((section) => {
            const current = pathname.startsWith(section.href);
            return (
              <Link
                key={section.href}
                href={section.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "type-control inline-flex min-h-11 items-center border-b-2 px-1 font-semibold",
                  current
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {section.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-wrap items-center gap-x-3">
          <p className="type-help min-w-0 [overflow-wrap:anywhere]">
            {data.operator.name}, {data.operator.role}
          </p>
          <Button
            variant="ghost"
            size="sm"
            disabled={signingOut.isLoading}
            onClick={() => {
              void signOut().then(() => {
                router.replace(SIGN_IN);
              });
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
      <main className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-6">
        {children(data)}
      </main>
    </>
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
