import { SiteMapPage } from "@/components/site/pages";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("/site-map");

export default function Page() {
  return <SiteMapPage />;
}
