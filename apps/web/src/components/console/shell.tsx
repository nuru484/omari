"use client";

import type { ConsoleSession, OperatorPermission } from "@omari/core";

import { ChevronDown } from "lucide-react";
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
  { href: "/console/banks", label: "Banks", permission: "bank.manage" },
];

/** The sections an operator's role opens, in the order of the console's rail. */
export const sectionsFor = (permissions: readonly OperatorPermission[]) =>
  SECTIONS.filter((section) => permissions.includes(section.permission));

/**
 * The console behind its sign-in: who is signed in, the sections their role
 * opens, and the page. Only the API's own refusal sends an operator to sign
 * in; a failed connection says so and offers another try. The API enforces
 * every permission; this only decides what to draw.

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
  const isCurrent = (href: string) => pathname.startsWith(href);
  const links = (
    <ul className="grid gap-0.5">
      {sections.map((section) => (
        <li key={section.href}>
          <Link
            href={section.href}
            aria-current={isCurrent(section.href) ? "page" : undefined}
            className={cn(
              "type-control flex min-h-11 items-center rounded-control px-2 font-semibold lg:min-h-9",
              isCurrent(section.href)
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {section.label}
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b bg-card px-4 py-1.5">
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
      {/* UI-SPEC 2.3: the sections sit in a rail on the left from 1024 px,
          and behind a menu that names the page being read below that. */}
      <div className="mx-auto grid w-full max-w-7xl gap-5 px-4 py-6 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-8">
        {/* A page is a new shell, so the menu is shut again on each one. */}
        <details className="group border-b lg:hidden">
          <summary className="type-control flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {sections.find((section) => isCurrent(section.href))?.label ??
                "Menu"}
            </span>
            <span className="type-help flex flex-none items-center gap-1">
              Menu
              <ChevronDown
                aria-hidden
                className="size-4 group-open:rotate-180"
              />
            </span>
          </summary>
          <nav aria-label="Console" className="pb-3">
            {links}
          </nav>
        </details>
        <nav
          aria-label="Console"
          className="hidden content-start self-start lg:sticky lg:top-4 lg:grid lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto"
        >
          {links}
        </nav>
        <main className="grid min-w-0 content-start gap-5">
          {children(data)}
        </main>
      </div>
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
