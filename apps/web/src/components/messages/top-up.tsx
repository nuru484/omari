"use client";

import { can, type MembershipView } from "@omari/core";

import { ButtonLink } from "@/components/ui/button";
import { useSmsCreditsQuery } from "@/redux/messages-api";

/** To the SMS bundles, and only while there is one to buy. */
export function TopUpSms({
  className,
  me,
  size,
}: {
  className?: string;
  me: MembershipView;
  size?: "sm";
}) {
  const { businessId } = me;
  const buys = me.status === "APPROVED" && can(me, "sms_credits.buy");
  const { data } = useSmsCreditsQuery({ businessId }, { skip: !buys });
  return buys && data && data.packs.length > 0 ? (
    <ButtonLink
      variant="outline"
      href={`/app/b/${businessId}/texts`}
      {...(size ? { size } : {})}
      {...(className ? { className } : {})}
    >
      Top up SMS
    </ButtonLink>
  ) : null;
}
