import type { Metadata } from "next";

import { HomePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Home" };

export default function Page() {
  return <HomePage />;
}
