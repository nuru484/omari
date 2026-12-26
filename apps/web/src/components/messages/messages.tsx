"use client";

import { can, type MembershipView } from "@omari/core";
import Link from "next/link";

import { CampaignList } from "./campaigns";

/** Messages to customers (design 7.20): what was sent and what is on its way. */
export function Messages({ me }: { me: MembershipView }) {
  const base = `/app/b/${me.businessId}`;
  const link = "font-semibold text-primary-strong underline underline-offset-4";
  return (
    <div className="grid gap-6">
      <h1 className="sr-only">Messages</h1>
      <CampaignList me={me} />
      <p className="type-body flex flex-wrap gap-x-6 gap-y-2">
        {can(me.role, "sms_credits.buy") ? (
          <Link href={`${base}/texts`} className={link}>
            See your SMS balance, or buy more
          </Link>
        ) : null}
        <Link href={`${base}/sms`} className={link}>
          Change the name they come from
        </Link>
      </p>
    </div>
  );
}
