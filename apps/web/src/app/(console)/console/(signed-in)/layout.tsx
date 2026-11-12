import type { ReactNode } from "react";

import { ConsoleFrame } from "@/components/console/shell";

// The console's pages share a frame, so the sidebar stays while they change.
export default function ConsoleSignedInLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <ConsoleFrame>{children}</ConsoleFrame>;
}
