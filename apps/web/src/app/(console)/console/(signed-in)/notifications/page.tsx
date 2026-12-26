import type { Metadata } from "next";

import { ConsoleNotificationsPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return <ConsoleNotificationsPage />;
}
