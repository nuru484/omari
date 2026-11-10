import type { Metadata } from "next";
import { Suspense } from "react";

import { ConsoleSetupForm } from "@/components/console/auth";

export const metadata: Metadata = { title: "Choose a password" };

export default function ConsoleSetupPage() {
  return (
    <main className="mx-auto grid w-full max-w-sm gap-6 px-4 py-10">
      <h1 className="type-page-title">Choose your password</h1>
      {/* The form reads the link's token from the address. */}
      <Suspense>
        <ConsoleSetupForm />
      </Suspense>
    </main>
  );
}
