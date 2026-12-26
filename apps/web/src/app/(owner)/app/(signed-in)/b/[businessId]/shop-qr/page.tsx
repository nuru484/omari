import type { Metadata } from "next";

import { ShopQrsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Shop QR" };

export default function Page() {
  return <ShopQrsPage />;
}
