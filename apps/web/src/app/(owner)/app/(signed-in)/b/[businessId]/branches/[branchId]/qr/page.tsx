import type { Metadata } from "next";

import { ShopQrPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Shop QR" };

export default function Page() {
  return <ShopQrPage />;
}
