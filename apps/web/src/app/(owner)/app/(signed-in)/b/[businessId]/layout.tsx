import type { ReactNode } from "react";

import { BusinessFrame } from "@/components/business/business-shell";

// One business's pages share a frame, so the sidebar stays while they change.
export default async function BusinessLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return <BusinessFrame businessId={businessId}>{children}</BusinessFrame>;
}
