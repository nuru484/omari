import { FeaturesPage } from "@/components/site/pages";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/features");

export default function Page() {
  return <FeaturesPage />;
}
