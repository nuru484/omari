import { redirect } from "next/navigation";

// People are let in, not phones: who may sell is under Staff.
export default async function Page({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  redirect(`/app/b/${(await params).businessId}/staff`);
}
