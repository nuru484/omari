"use client";

import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";

/** A route's error boundary: the 500 of the error set, with the server's digest to quote. */
export default function RouteError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const digest =
    error instanceof Error &&
    "digest" in error &&
    typeof error.digest === "string"
      ? error.digest
      : undefined;
  return (
    <main className="flex min-h-dvh items-center">
      <ErrorState
        code="500"
        title="Something went wrong"
        description="This page could not be shown. Try again. If it keeps happening, quote the reference to Omari support."
        reference={digest}
        actions={<Button onClick={retry}>Try again</Button>}
      />
    </main>
  );
}
