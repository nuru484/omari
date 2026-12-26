import { redirect } from "next/navigation";

// Every branch's QR stands on the one Shop QR page; old links still arrive.
export default async function Page({
  params,
}: {
  params: Promise<{ branchId: string; businessId: string }>;
}) {
  const { branchId, businessId } = await params;
  redirect(`/app/b/${businessId}/shop-qr?branch=${branchId}`);
}
