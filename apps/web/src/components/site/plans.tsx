import type { PlanOffer, SiteOffers } from "@omari/core";

import Link from "next/link";

import { cedis, percent } from "@/lib/offers-api";
import { site } from "@/lib/site";

const days = (count: number) =>
  `${String(count)} ${count === 1 ? "day" : "days"}`;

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
      ? `${plan.smsAllowance.toLocaleString("en-GH")} texts to customers every month`
      : "Texts bought as you need them",
    plan.feeBasisPoints > 0
      ? `${percent(plan.feeBasisPoints)} Omari fee on each mobile money payment`
      : "No Omari fee on mobile money payments",
  ];
  return (
    <PlanCard
      action={free ? "Start free" : `Free for ${days(trialDays)}`}
      figure={free ? "Free" : cedis(plan.price)}
      first={plan.isDefault}
      href={site.start}
      lines={lines}
      name={plan.name}
      note={
        plan.isDefault ? "Where you start" : free ? "No charge" : "Every month"
      }
      {...(free ? {} : { per: "a month" })}
    />
  );
}

/** A plan's card: the one to start on is orange, the rest are white. */
function PlanCard({
  action,
  figure,
  first = false,
  href,
  lines,
  name,
  note,
  per,
}: {
  action: string;
  figure: string;
  first?: boolean;
  href: string;
  lines: string[];
  name: string;
  note: string;
  per?: string;
}) {
  return (
    <article
      className={`site-plan flex flex-col items-center px-7 py-12 text-center ${first ? "site-plan-first lg:-my-3" : ""}`}
    >
      <p className="grid gap-1 leading-none">
        <span
          className={`text-[2.5rem] leading-none font-bold ${first ? "" : "text-[rgb(26_26_26/0.75)]"}`}
        >
          {figure}
        </span>
        {per ? <span className="text-sm">{per}</span> : null}
      </p>
      <h3 className="mt-5 font-display text-[1.375rem] leading-[1.4] font-bold [overflow-wrap:anywhere]">
        {name}
      </h3>
      <p className={`text-sm ${first ? "" : "site-accent-small"}`}>{note}</p>
      <ul
        className={`mt-5 mb-9 grid gap-2.5 leading-[1.6] ${first ? "" : "text-[#5f5b53]"}`}
      >
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Link
        href={href}
        className={`site-btn mt-auto ${first ? "site-btn-ink" : ""}`}
      >
        {action}
      </Link>
    </article>
  );
}

/** For a business no listed plan fits: its terms are agreed with it. */
function Enterprise() {
  return (
    <PlanCard
      action="Talk to us"
      figure="Let's talk"
      href="/contact"
      lines={[
        "For chains, distributors and franchises",
        "Branches, staff and phones set to your size",
        "A plan and a price agreed with you",
        "Everything Omari does, as on every plan",
      ]}
      name="Enterprise"
      note="Made to measure"
    />
  );
}

/**
 * The plans on offer, as the console has them, and the one that is agreed
 * by talking. The site states no price of its own.
 */
export function Plans({ offers }: { offers: SiteOffers }) {
  const count = offers.plans.length + 1;
  // Four fit across; past that they go three to a row, the last row centred.
  const width =
    count === 4
      ? "xl:w-[calc(25%-1.5rem)]"
      : "lg:w-[calc(33.333%-1.334rem)] lg:max-w-105";
  const cards = [
    ...offers.plans.map((plan) => (
      <Plan key={plan.id} plan={plan} trialDays={offers.trialDays} />
    )),
    <Enterprise key="enterprise" />,
  ];
  return (
    <ul className="flex flex-wrap justify-center gap-8">
      {cards.map((card) => (
        <li
          key={card.key}
          className={`grid w-full max-w-105 md:w-[calc(50%-1rem)] ${width}`}
        >
          {card}
        </li>
      ))}
    </ul>
  );
}
