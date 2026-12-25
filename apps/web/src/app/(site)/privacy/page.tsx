import { LegalPage } from "@/components/legal-page";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/privacy");

export default function Page() {
  return <LegalPage kind="PRIVACY" />;
}
