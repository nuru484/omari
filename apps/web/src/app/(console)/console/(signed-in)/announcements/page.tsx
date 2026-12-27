import type { Metadata } from "next";

import { AnnouncementsPage } from "@/components/console/pages";

export const metadata: Metadata = { title: "Announcements" };

export default function Page() {
  return <AnnouncementsPage />;
}
