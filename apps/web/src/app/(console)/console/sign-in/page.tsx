import type { Metadata } from "next";

import { ConsoleSignInForm } from "@/components/console/auth";
import { ConsoleAuthFrame } from "@/components/console/auth-frame";
import { sendOnSignedIn } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function ConsoleSignInPage() {
  await sendOnSignedIn("console", "/console");
  return (
    <ConsoleAuthFrame title="Sign in to the console">
      <ConsoleSignInForm />
    </ConsoleAuthFrame>
  );
}
