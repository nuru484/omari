"use client";

import { localPhone } from "@omari/core";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { ConfirmSignOut } from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shownError } from "@/lib/api-error";
import { useMeQuery, useSignOutMutation } from "@/redux/auth-api";

const SIGN_IN = "/app/sign-in";

/**
 * Shows its pages to a signed-in person and sends anyone else to sign in.
 * Only the API's own refusal sends them: a failed connection or a server
 * fault says so and offers another try, and signs nobody out. The API
 * enforces access; this only decides what to draw.
 */
export function SignedIn({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isFetching, refetch } = useMeQuery();
  const refused =
    error !== undefined && "status" in error && error.status === 401;
  useEffect(() => {
    if (refused) router.replace(SIGN_IN);
  }, [refused, router]);

  // A business's pages draw their own frame and hold its places while they
  // wait, so it stands still from the first paint.
  if (data || (!error && /^\/app(\/b\/|$)/.test(pathname))) return children;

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
}

/**
 * Who is signed in, and the way out, for a page with no sidebar to carry
 * them: the list of a person's businesses.
 */
export function AccountBar() {
  const router = useRouter();
  const { data } = useMeQuery();
  const [signOut, signingOut] = useSignOutMutation();
  const [leaving, setLeaving] = useState(false);
  if (!data) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b bg-card px-4 py-1.5">
      <p className="type-help">
        Signed in as{" "}
        <span className="whitespace-nowrap">
          {localPhone(data.person.phone)}
        </span>
      </p>
      <Button
        variant="ghost"
        size="sm"
        disabled={signingOut.isLoading}
        onClick={() => {
          setLeaving(true);
        }}
      >
        Sign out
      </Button>
      {leaving ? (
        <ConfirmSignOut
          onClose={() => {
            setLeaving(false);
          }}
          onSignOut={async () => {
            await signOut();
            router.replace(SIGN_IN);
          }}
        />
      ) : null}
    </div>
  );
}

/** The sign-in page's side of the gate: someone already signed in goes straight to /app. */
export function SignedOutOnly({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data } = useMeQuery();
  useEffect(() => {
    if (data) router.replace("/app");
  }, [data, router]);
  return children;
}
