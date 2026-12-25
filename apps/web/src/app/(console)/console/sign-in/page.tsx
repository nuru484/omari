import type { Metadata } from "next";

import { ConsoleSignInForm } from "@/components/console/auth";
import { ConsoleAuthFrame } from "@/components/console/auth-frame";

export const metadata: Metadata = { title: "Sign in" };

export default function ConsoleSignInPage() {
  return (
    <ConsoleAuthFrame title="Sign in to the console">
      <ConsoleSignInForm />
    </ConsoleAuthFrame>
  );
}
