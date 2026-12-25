import type { Metadata } from "next";
import { Suspense } from "react";

import { ConsoleSetupForm } from "@/components/console/auth";
import { ConsoleAuthFrame } from "@/components/console/auth-frame";

export const metadata: Metadata = { title: "Choose a password" };

export default function ConsoleSetupPage() {
  return (
    <ConsoleAuthFrame title="Choose your password">
      {/* The form reads the link's token from the address. */}
      <Suspense>
        <ConsoleSetupForm />
      </Suspense>
    </ConsoleAuthFrame>
  );
}
