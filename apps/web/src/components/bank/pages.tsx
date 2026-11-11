"use client";

import { useParams } from "next/navigation";

import { BankBusiness, BankBusinesses } from "./businesses";
import { BankGate } from "./shell";

export const BankHomePage = () => (
  <BankGate>
    {(session) => <BankBusinesses bank={session.user.bank} />}
  </BankGate>
);

export function BankBusinessPage() {
  const { businessId } = useParams<{ businessId: string }>();
  return <BankGate>{() => <BankBusiness businessId={businessId} />}</BankGate>;
}
