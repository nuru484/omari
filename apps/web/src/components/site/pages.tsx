import type { PlanOffer, SiteOffers } from "@omari/core";

import { Check, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";

import { cedis, percent } from "@/lib/offers-api";
import { site } from "@/lib/site";

import { ContactComposer } from "./contact-composer";
import { Faq } from "./faq";
import { FEATURES } from "./features-data";
import { FinalCta } from "./home";
import { SectionHead, StartActions } from "./site-shell";

/** The top of a page that is not the home page. */
function PageHead({
  children,
  kicker,
  title,
}: {
  children: string;
  kicker: string;
  title: string;
}) {
  return (
    <section className="site-ink">
      <div className="site-wrap grid gap-4 py-16 text-center lg:py-20">
        <p className="site-arrive text-[0.8125rem] font-bold tracking-[0.08em] text-[var(--site-gold)] uppercase">
          {kicker}
        </p>
        <h1
          className="site-display site-arrive mx-auto max-w-3xl !text-[clamp(2rem,1.2rem+3.4vw,3.25rem)]"
          style={{ "--i": 1 } as React.CSSProperties}
        >
          {title}
        </h1>
        <p
          className="site-lead site-arrive mx-auto max-w-2xl text-white/80"
          style={{ "--i": 2 } as React.CSSProperties}
        >
          {children}
        </p>
      </div>
    </section>
  );
}

/** Every feature, by the part of the shop it serves. */
export function FeaturesPage() {
  return (
    <>
      <PageHead
        kicker="Features"
        title="Everything a shop needs, and nothing it does not"
      >
        Omari replaces the exercise book, the calculator and the guesswork. Here
        is all of it.
      </PageHead>
      <section className="site-wrap grid gap-5 py-16 md:grid-cols-2 lg:py-24">
        {FEATURES.map(({ icon: Icon, lead, points, title }) => (
          <article key={title} className="site-card site-reveal grid gap-4">
            <div className="flex items-center gap-3">
              <span className="site-icon">
                <Icon aria-hidden className="size-5" />
              </span>
              <h2 className="font-display text-2xl font-bold tracking-tight">
                {title}
              </h2>
            </div>
            <p className="text-base font-medium">{lead}</p>
            <ul className="grid gap-2.5">
              {points.map((point) => (
                <li
                  key={point}
                  className="flex gap-2.5 text-[0.9375rem] leading-relaxed text-muted-foreground"
                >
                  <Check
                    aria-hidden
                    className="mt-1 size-4 shrink-0 text-success"
                    strokeWidth={3}
                  />
                  {point}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </section>
      <FinalCta />
    </>
  );
}

const limit = (count: null | number, one: string, many: string) =>
  count === null
    ? `Unlimited ${many}`
    : `${String(count)} ${count === 1 ? one : many}`;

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
      className={`site-card site-reveal relative flex flex-col gap-5 ${plan.isDefault ? "border-primary ring-4 ring-primary/10" : ""}`}
    >
      {plan.isDefault ? (
        <p className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-1 text-xs font-bold text-white">
          Where you start
        </p>
      ) : null}
      <h2 className="font-display text-xl font-bold tracking-tight [overflow-wrap:anywhere]">
        {plan.name}
      </h2>
      <p>
        <span className="font-display text-5xl font-bold tracking-tight">
          {free ? "Free" : cedis(plan.price)}
        </span>
        {free ? null : <span className="text-muted-foreground"> a month</span>}
      </p>
      <ul className="grid gap-2.5">
        {lines.map((line) => (
          <li key={line} className="flex gap-2.5 text-[0.9375rem]">
            <Check
              aria-hidden
              className="mt-1 size-4 shrink-0 text-success"
              strokeWidth={3}
            />
            {line}
          </li>
        ))}
      </ul>
      <Link
        href={site.start}
        className={`site-btn mt-auto ${plan.isDefault ? "site-btn-primary" : "site-btn-line"}`}
      >
        {free ? "Start free" : `Start free for ${String(trialDays)} days`}
      </Link>
    </article>
  );
}

const INCLUDED = [
  "Selling by cash, mobile money and credit",
  "Selling with no internet",
  "Stock, deliveries, stocktakes and expiry dates",
  "Customers and the credit book",
  "Reports on your phone and in a browser",
  "Your records, yours to export at any time",
];

/** The plans as the console has them; the page states no price of its own. */
export function PricingPage({ offers }: { offers: null | SiteOffers }) {
  return (
    <>
      <PageHead
        kicker="Pricing"
        title={
          offers
            ? `Free for ${String(offers.trialDays)} days. No paperwork to start.`
            : "Start free. No paperwork to start."
        }
      >
        Try everything with your own products and your own customers. You pay
        nothing until the trial ends, and you pay by mobile money.
      </PageHead>
      <section className="site-wrap grid gap-12 py-16 lg:py-24">
        {offers && offers.plans.length > 0 ? (
          <div
            className={`mx-auto grid w-full gap-6 ${offers.plans.length === 1 ? "max-w-md" : offers.plans.length === 2 ? "max-w-3xl md:grid-cols-2" : "md:grid-cols-2 lg:grid-cols-3"}`}
          >
            {offers.plans.map((plan) => (
              <Plan key={plan.id} plan={plan} trialDays={offers.trialDays} />
            ))}
          </div>
        ) : (
          <div className="site-card mx-auto grid max-w-xl justify-items-center gap-4 text-center">
            <h2 className="font-display text-2xl font-bold">
              Prices are on their way
            </h2>
            <p className="text-muted-foreground">
              We could not load the plans just now. Start free today, or ask us
              and we will tell you what each plan costs.
            </p>
            <StartActions more={{ href: "/contact", label: "Ask us" }} />
          </div>
        )}
        <div className="site-reveal mx-auto grid w-full max-w-3xl gap-5 rounded-[1.75rem] bg-primary-tint p-7 sm:p-9">
          <h2 className="font-display text-2xl font-bold tracking-tight">
            Every plan includes
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {INCLUDED.map((line) => (
              <li
                key={line}
                className="flex gap-2.5 text-[0.9375rem] font-medium"
              >
                <Check
                  aria-hidden
                  className="mt-1 size-4 shrink-0 text-primary"
                  strokeWidth={3}
                />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="site-wrap grid gap-10 pb-20 lg:pb-28">
        <SectionHead kicker="Questions" title="Before you start" />
        <Faq offers={offers} />
      </section>
      <FinalCta />
    </>
  );
}

/** Marks a detail that stands in for the real one (lib/site.ts). */
function Standin() {
  return site.contact.placeholder ? (
    <span className="ml-2 rounded-full bg-warning-tint px-2 py-0.5 align-middle text-[0.6875rem] font-semibold text-warning">
      Placeholder
    </span>
  ) : null;
}

/** The ways to reach Omari, and a message started for the visitor. */
export function ContactPage() {
  const { address, email, hours, phone, whatsapp } = site.contact;
  const ways = [
    {
      detail: phone,
      href: `tel:${phone.replaceAll(" ", "")}`,
      icon: Phone,
      note: hours,
      title: "Call us",
    },
    {
      detail: "Chat with us on WhatsApp",
      href: `https://wa.me/${whatsapp}`,
      icon: MessageCircle,
      note: "The quickest way to get an answer",
      title: "WhatsApp",
    },
    {
      detail: email,
      href: `mailto:${email}`,
      icon: Mail,
      note: "We answer within one working day",
      title: "Email",
    },
    {
      detail: address,
      href: null,
      icon: MapPin,
      note: hours,
      title: "Find us",
    },
  ];
  return (
    <>
      <PageHead kicker="Contact" title="Talk to a person, not a robot">
        A question before you start, help setting up your shop, or a problem at
        the counter: we are here for it.
      </PageHead>
      <section className="site-wrap grid gap-8 py-16 lg:grid-cols-[1fr_1.1fr] lg:gap-12 lg:py-24">
        <ul className="grid content-start gap-4 sm:grid-cols-2 lg:grid-cols-1">
          {ways.map(({ detail, href, icon: Icon, note, title }) => (
            <li key={title} className="site-card site-reveal flex gap-4">
              <span className="site-icon shrink-0">
                <Icon aria-hidden className="size-5" />
              </span>
              <div className="grid min-w-0 gap-0.5">
                <h2 className="font-display text-lg font-bold">
                  {title}
                  <Standin />
                </h2>
                {href ? (
                  <a
                    href={href}
                    className="font-semibold text-primary underline-offset-4 [overflow-wrap:anywhere] hover:underline"
                  >
                    {detail}
                  </a>
                ) : (
                  <p className="font-semibold">{detail}</p>
                )}
                <p className="text-sm text-muted-foreground">{note}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="site-card site-reveal grid content-start gap-5 !p-7">
          <div className="grid gap-1.5">
            <h2 className="font-display text-2xl font-bold tracking-tight">
              Send us a message
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Write it here and send it from WhatsApp or your email, so the
              answer comes straight back to you.
            </p>
          </div>
          <ContactComposer email={email} whatsapp={whatsapp} />
        </div>
      </section>
    </>
  );
}
