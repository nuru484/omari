import type { Metadata } from "next";

import { ContactPage } from "@/components/site/pages";

export const metadata: Metadata = {
  description:
    "Call, WhatsApp or email Omari: questions before you start, help setting up, or a problem at the counter.",
  title: "Contact",
};

export default function Page() {
  return <ContactPage />;
}
