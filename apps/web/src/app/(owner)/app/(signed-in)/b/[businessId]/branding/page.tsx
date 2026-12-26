import type { Metadata } from "next";

import { BrandingPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Branding" };

export default function Page() {
  return <BrandingPage />;
}
