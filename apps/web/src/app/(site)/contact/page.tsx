import { ContactPage } from "@/components/site/pages";
import { readContact } from "@/lib/offers-api";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/contact");

export default async function Page() {
  return <ContactPage contact={await readContact()} />;
}
