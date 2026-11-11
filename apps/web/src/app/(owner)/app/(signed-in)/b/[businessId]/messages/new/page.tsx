import type { Metadata } from "next";

import { NewMessagePage } from "@/components/business/pages";

export const metadata: Metadata = { title: "New message" };

export default function Page() {
  return <NewMessagePage />;
}
