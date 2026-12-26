import type { Metadata } from "next";

import { ShopQrPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Shop QR" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string | string[] }>;
}) {
  const { branch } = await searchParams;
  return <ShopQrPage branchId={typeof branch === "string" ? branch : ""} />;
}
