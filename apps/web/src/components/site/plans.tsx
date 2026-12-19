import type { PlanOffer, SiteOffers } from "@omari/core";

import { Check } from "lucide-react";
import Link from "next/link";

import { cedis, percent } from "@/lib/offers-api";
import { site } from "@/lib/site";

const limit = (count: null | number, one: string, many: string) =>
  count === null
    ? `Unlimited ${many}`
    : `${String(count)} ${count === 1 ? one : many}`;

/** The least a plan costs a month, among those that cost anything. */
export function cheapest(offers: SiteOffers): null | string {
  const prices = offers.plans
    .map((plan) => BigInt(plan.price))
    .filter((price) => price > 0n);
  if (prices.length === 0) return null;
  return cedis(
    prices.reduce((low, price) => (price < low ? price : low)).toString(),
  );
}

/** One plan as the console has it: its price, then what it allows. */
function Plan({ plan, trialDays }: { plan: PlanOffer; trialDays: number }) {
  const free = plan.price === "0";
  const lines = [
    limit(plan.maxBranches, "branch", "branches"),
    plan.maxStaff === 0
      ? "For an owner working alone"
      : `${limit(plan.maxStaff, "member of staff", "members of staff")} besides you`,
    limit(plan.maxDevices, "phone at the counter", "phones at the counter"),
    plan.smsAllowance > 0
      ? `${plan.smsAllowance.toLocaleString("en-GH")} SMS credits every month`
      : "SMS credits bought as you need them",
    plan.feeBasisPoints > 0
      ? `${percent(plan.feeBasisPoints)} Omari fee on each mobile money payment`
      : "No Omari fee on mobile money payments",
  ];
  return (
    <article
      className={`site-card site-lift site-reveal relative flex flex-col gap-6 !p-9 ${plan.isDefault ? "site-shadow" : ""}`}
    >
      {plan.isDefault ? (
        <p className="absolute -top-4 left-9 rounded-[var(--site-leaf-small)] bg-[var(--site-accent)] px-4 py-1.5 text-xs font-extrabold tracking-wide uppercase">
          Where you start
        </p>
      ) : null}
      <h3 className="font-display text-2xl font-extrabold tracking-tight [overflow-wrap:anywhere]">
        {plan.name}
      </h3>
      <p className="border-b border-[var(--site-ink)]/10 pb-6">
        <span className="font-display text-[2.75rem] leading-none font-extrabold tracking-tight">
          {free ? "Free" : cedis(plan.price)}
        </span>
        {free ? null : (
          <span className="mt-1 block text-sm opacity-70">a month</span>
        )}
      </p>
      <ul className="grid gap-3">
        {lines.map((line) => (
          <li key={line} className="flex gap-3 text-[0.9375rem]">
            <Check
              aria-hidden
              className="site-accent mt-0.5 size-5 shrink-0"
              strokeWidth={3}
            />
            {line}
          </li>
        ))}
      </ul>
      <Link
        href={site.start}
        className={`site-btn mt-auto ${plan.isDefault ? "site-btn-accent" : "site-btn-primary"}`}
      >
        {free ? "Start free" : `Start free for ${String(trialDays)} days`}
      </Link>
    </article>
  );
}

/** For a business no listed plan fits: its terms are agreed with it. */
function Enterprise() {
  return (
    <article className="site-ink site-reveal flex flex-col gap-6 rounded-[var(--site-leaf)] p-9">
      <h3 className="font-display text-2xl font-extrabold tracking-tight">
        Enterprise
      </h3>
      <p className="border-b border-white/15 pb-6">
        <span className="font-display text-5xl font-extrabold tracking-tight">
          Let&apos;s talk
        </span>
      </p>
      <ul className="grid gap-3">
        {[
          "For chains, distributors and franchises",
          "Branches, staff and phones set to your size",
          "A plan and a price agreed with you",
          "Everything Omari does, as on every plan",
        ].map((line) => (
          <li key={line} className="flex gap-3 text-[0.9375rem] text-white/85">
            <Check
              aria-hidden
              className="site-accent mt-0.5 size-5 shrink-0"
              strokeWidth={3}
            />
            {line}
          </li>
        ))}
      </ul>
      <Link href="/contact" className="site-btn site-btn-ghost mt-auto">
        Talk to us
      </Link>
    </article>
  );
}

/**
 * The plans on offer, as the console has them, and the one that is agreed
 * by talking. The site states no price of its own.
 */
export function Plans({ offers }: { offers: SiteOffers }) {
  const count = offers.plans.length + 1;
  return (
    <div
      className={`mx-auto grid w-full gap-x-6 gap-y-10 ${count === 2 ? "max-w-3xl md:grid-cols-2" : count === 3 ? "md:grid-cols-3" : "md:grid-cols-2 xl:grid-cols-4"}`}
    >
      {offers.plans.map((plan) => (
        <Plan key={plan.id} plan={plan} trialDays={offers.trialDays} />
      ))}
      <Enterprise />
    </div>
  );
}
