import type { Metadata } from "next";

import { BankSignInForm } from "@/components/bank/auth";

export const metadata: Metadata = { title: "Sign in" };

export default function BankSignInPage() {
  return (
    <main className="mx-auto grid w-full max-w-sm gap-6 px-4 py-10">
      <div className="grid gap-1">
        <h1 className="type-page-title">Sign in</h1>
        <p className="type-help">
          For banks that businesses on Omari have authorised to see their
          records.
        </p>
      </div>
      <BankSignInForm />
    </main>
  );
}
