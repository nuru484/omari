import { ContactPage } from "@/components/site/pages";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/contact");

export default function Page() {
  return <ContactPage />;
}
