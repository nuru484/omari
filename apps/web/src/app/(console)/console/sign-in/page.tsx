import type { Metadata } from "next";

import { ConsoleSignInForm } from "@/components/console/auth";

export const metadata: Metadata = { title: "Sign in" };

export default function ConsoleSignInPage() {
  return (
    <main className="mx-auto grid w-full max-w-sm gap-6 px-4 py-10">
      <h1 className="type-page-title">Sign in to the console</h1>
      <ConsoleSignInForm />
    </main>
  );
}
