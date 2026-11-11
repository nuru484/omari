"use client";

import type { BankSession } from "@omari/core";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shownError } from "@/lib/api-error";
import { useBankMeQuery, useBankSignOutMutation } from "@/redux/bank-api";

const SIGN_IN = "/bank/sign-in";

/**
 * The banks' pages behind their sign-in: who is signed in and for which
 * bank, and the page. Only the API's own refusal sends someone to sign in;
 * a failed connection says so and offers another try. The API decides what
 * a bank may read; this only draws it.
 */
export function BankGate({
  children,
}: {
  children: (session: BankSession) => ReactNode;
}) {
  const router = useRouter();
  const { data, error, isFetching, refetch } = useBankMeQuery();
  const [signOut, signingOut] = useBankSignOutMutation();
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

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b bg-card px-4 py-1.5">
        <p className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
          {data.user.bank}
        </p>
        <div className="flex flex-wrap items-center gap-x-3">
          <p className="type-help min-w-0 [overflow-wrap:anywhere]">
            {data.user.name}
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
