import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { ReceiptView } from "@/components/receipt-view";
import { readReceipt } from "@/lib/receipt-api";

export const metadata: Metadata = { title: "Your receipt" };

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const receipt = await readReceipt(token);
  if (!receipt) notFound();
  return <ReceiptView receipt={receipt} />;
}
