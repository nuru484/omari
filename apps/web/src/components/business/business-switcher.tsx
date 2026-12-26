"use client";

import type { MembershipView } from "@omari/core";

import { Check, ChevronsUpDown } from "lucide-react";
import Link from "next/link";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { BusinessLogo, roleWord } from "./shared";

/** Where this browser keeps the business last opened, to open it again. */
const LAST = "omari.business";
export const rememberBusiness = (businessId: string) => {
  window.localStorage.setItem(LAST, businessId);
};
/** The business to open first: the last one, or else the first that is open. */
export function businessToOpen(
  businesses: readonly MembershipView[],
): MembershipView | undefined {
  const open = businesses.filter((one) => one.status !== "CLOSED");
  const last = window.localStorage.getItem(LAST);
  return open.find((one) => one.businessId === last) ?? open[0];
}

function Named({ business }: { business: MembershipView }) {
  return (
    <>
      <BusinessLogo
        brand={business.brand}
        name={business.name}
        className="size-10 text-lg"
      />
      <span className="grid min-w-0 flex-1 gap-0.5 text-left">
        <span
          title={business.name}
          className="type-body line-clamp-1 font-semibold [overflow-wrap:anywhere]"
        >
          {business.name}
        </span>
        <span className="type-help">{roleWord(business.role)}</span>
      </span>
    </>
  );
}

/**
 * The business being looked at, over the menu. For someone with more than
 * one it opens a list to change to another, in place.
 */
export function BusinessSwitcher({
  businesses,
  me,
}: {
  businesses: readonly MembershipView[];
  me: MembershipView;
}) {
  const open = businesses.filter((one) => one.status !== "CLOSED");
  const row = "flex w-full min-w-0 items-center gap-3 rounded-control";
  if (open.length < 2)
    return (
      <div className={row}>
        <Named business={me} />
      </div>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${me.name}. Change business`}
        className={cn(
          row,
          "-mx-2 w-[calc(100%+1rem)] cursor-pointer px-2 py-1.5 transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted",
        )}
      >
        <Named business={me} />
        <ChevronsUpDown
          aria-hidden
          className="size-4 flex-none text-muted-foreground"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(24rem,70dvh)] w-72 overflow-y-auto"
      >
        <p className="type-help px-2 py-1.5">Your businesses</p>
        {open.map((one) => (
          <DropdownMenuItem
            key={one.businessId}
            render={<Link href={`/app/b/${one.businessId}`} />}
            {...(one.businessId === me.businessId
              ? { "aria-current": "true" as const }
              : {})}
            className="gap-3 py-2"
          >
            <Named business={one} />
            {one.businessId === me.businessId ? (
              <Check aria-hidden className="size-4 flex-none" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
