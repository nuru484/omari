import type { Metadata } from "next";

import { SignInForm } from "@/components/sign-in-form";
import { SignedOutOnly } from "@/components/signed-in";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="mx-auto grid w-full max-w-sm gap-6 px-4 py-10">
      <h1 className="type-page-title">Sign in</h1>
      <SignedOutOnly>
        <SignInForm />
      </SignedOutOnly>
    </main>
  );
}
