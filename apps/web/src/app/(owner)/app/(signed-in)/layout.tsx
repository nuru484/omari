import type { ReactNode } from "react";

import { SignedIn } from "@/components/signed-in";

// Every owner page but sign-in and the kit reference sits behind sign-in.
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return <SignedIn>{children}</SignedIn>;
}
