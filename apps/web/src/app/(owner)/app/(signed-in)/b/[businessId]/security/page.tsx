import { redirect } from "next/navigation";

// Signing in safely is part of a person's profile; old links still arrive.
export default async function Page({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  redirect(`/app/b/${(await params).businessId}/profile`);
}
