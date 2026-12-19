import type { SiteOffers } from "@omari/core";

import {
  ArrowRight,
  BadgeCheck,
  MessageSquareText,
  Signal,
  WifiOff,
} from "lucide-react";
import Link from "next/link";

import { cedis } from "@/lib/offers-api";
import { site } from "@/lib/site";

import { Faq } from "./faq";
import { FEATURES } from "./features-data";
import { HeroScene, PayMock, ReportMock, StockMock } from "./mocks";
import { SectionHead, StartActions } from "./site-shell";

const arrive = (i: number) => ({ "--i": i }) as React.CSSProperties;

function Hero({ offers }: { offers: null | SiteOffers }) {
  return (
    <section className="site-ink overflow-hidden">
      <div className="site-wrap grid items-center gap-14 pt-14 pb-20 lg:grid-cols-[1.05fr_1fr] lg:pt-20 lg:pb-28">
        <div className="grid gap-6">
          <p
            className="site-arrive site-glass w-max max-w-full px-3.5 py-1.5 text-[0.8125rem] font-semibold text-white/90"
            style={arrive(0)}
          >
            <span className="mr-2 inline-block size-2 rounded-full bg-[var(--site-mint)]" />
            Built for shops in Ghana
          </p>
          <h1 className="site-display site-arrive" style={arrive(1)}>
            Sell, count your stock and take{" "}
            <span className="text-[var(--site-gold)]">mobile money</span>. All
            on your phone.
          </h1>
          <p
            className="site-lead site-arrive max-w-xl text-white/80"
            style={arrive(2)}
          >
            Omari is the counter, the stock book and the credit book of your
            shop in one app. It works with or without internet, and your
            customers pay you by MTN, Telecel or AT money.
          </p>
          <div className="site-arrive" style={arrive(3)}>
            <StartActions
              onDark
              more={{ href: "/features", label: "See what it does" }}
            />
          </div>
          <p className="site-arrive text-sm text-white/65" style={arrive(4)}>
            {offers
              ? `Free for ${String(offers.trialDays)} days. Sign up in two minutes and sell today.`
              : "Sign up in two minutes and sell today."}
          </p>
        </div>
        <div className="py-6 lg:py-0">
          <HeroScene />
        </div>
      </div>
    </section>
  );
}

const FACTS = [
  { icon: WifiOff, text: "Sells with no internet" },
  { icon: Signal, text: "MTN, Telecel and AT money" },
  { icon: MessageSquareText, text: "Receipts by SMS" },
  { icon: BadgeCheck, text: "Start now, verify later" },
];

function Facts() {
  return (
    <section aria-label="In short" className="border-b bg-white">
      <ul className="site-wrap grid grid-cols-2 gap-x-6 gap-y-4 py-7 lg:grid-cols-4">
        {FACTS.map(({ icon: Icon, text }) => (
          <li
            key={text}
            className="flex items-center gap-3 text-[0.9375rem] font-semibold"
          >
            <span className="site-icon !size-9 !rounded-xl">
              <Icon aria-hidden className="size-[1.125rem]" />
            </span>
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Features() {
  return (
    <section className="site-wrap grid gap-12 py-20 lg:py-28">
      <SectionHead
        kicker="One app for the whole shop"
        title="Everything your shop does in a day"
      >
        No exercise books, no calculator, no guessing what is left on the shelf.
      </SectionHead>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.slice(0, 6).map(({ icon: Icon, lead, title }) => (
          <li
            key={title}
            className="site-card site-reveal grid content-start gap-3"
          >
            <span className="site-icon">
              <Icon aria-hidden className="size-5" />
            </span>
            <h3 className="font-display text-xl font-bold tracking-tight">
              {title}
            </h3>
            <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
              {lead}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-center">
        <Link
          href="/features"
          className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"
        >
          See every feature
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </p>
    </section>
  );
}

const TOUR = [
  {
    body: "Show your shop's QR code or let the customer dial your short code. They approve on their own phone, and the sale closes on yours the moment the money lands. No POS machine, and no checking your phone for an SMS that may be fake.",
    kicker: "Get paid",
    mock: <PayMock />,
    title: "Mobile money you can trust at the counter",
  },
  {
    body: "Every sale takes stock off the shelf for you. Omari tells you what is running low and what is about to expire, so you reorder in time and stop throwing money away.",
    kicker: "Stay stocked",
    mock: <StockMock />,
    title: "Know what is on your shelves without counting",
  },
  {
    body: "Open Omari in any browser to see what was sold and by whom, what was paid in cash, mobile money and credit, and what you spent. Even when you are not at the shop.",
    kicker: "Stay in charge",
    mock: <ReportMock />,
    title: "See your day from anywhere",
  },
];

function Tour() {
  return (
    <section className="border-y bg-white">
      <div className="site-wrap grid gap-20 py-20 lg:gap-28 lg:py-28">
        {TOUR.map((step, index) => (
          <div
            key={step.title}
            className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16"
          >
            <div
              className={`site-reveal grid gap-4 ${index % 2 === 1 ? "lg:order-2" : ""}`}
            >
              <p className="site-kicker">{step.kicker}</p>
              <h2 className="site-title">{step.title}</h2>
              <p className="site-lead text-muted-foreground">{step.body}</p>
            </div>
            {step.mock}
          </div>
        ))}
      </div>
    </section>
  );
}

function Steps({ offers }: { offers: null | SiteOffers }) {
  const steps = [
    {
      body: "Your phone number, the code we text you, and a password.",
      title: "Create your account",
    },
    {
      body: "Its name, what you sell, and the network of your number. Mobile money from your customers is paid to that number.",
      title: "Name your shop",
    },
    {
      body: "Add your products and make your first sale. Nothing waits on us.",
      title: "Start selling",
    },
  ];
  return (
    <section className="site-wrap grid gap-12 py-20 lg:py-28">
      <SectionHead kicker="Two minutes" title="Open your shop on Omari today">
        You do not wait for anyone to approve you before you sell.
      </SectionHead>
      <ol className="grid gap-4 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className="site-card site-reveal grid content-start gap-3"
          >
            <span className="font-display text-5xl leading-none font-bold text-primary/20">
              {index + 1}
            </span>
            <h3 className="font-display text-xl font-bold tracking-tight">
              {step.title}
            </h3>
            <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
              {step.body}
            </p>
          </li>
        ))}
      </ol>
      {offers ? (
        <p className="site-reveal mx-auto max-w-2xl rounded-2xl bg-primary-tint px-5 py-4 text-center text-[0.9375rem] leading-relaxed">
          <strong>Then verify within {offers.verificationDays} days.</strong>{" "}
          Send your Ghana Card and a few details from the app so Omari can
          verify your business. Until then you can take up to GHS{" "}
          {offers.unverifiedLimitGhs.toLocaleString("en-GH")} by mobile money;
          cash and credit sales have no limit.
        </p>
      ) : null}
    </section>
  );
}

function PricingTeaser({ offers }: { offers: SiteOffers }) {
  const first = offers.plans.find((plan) => plan.isDefault) ?? offers.plans[0];
  return (
    <section className="site-wrap pb-20 lg:pb-28">
      <div className="site-ink site-reveal grid items-center gap-8 overflow-hidden rounded-[2rem] p-8 sm:p-12 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid gap-4">
          <p className="text-[0.8125rem] font-bold tracking-[0.08em] text-[var(--site-gold)] uppercase">
            Pricing
          </p>
          <h2 className="site-title">
            Free for {offers.trialDays} days. Then a plan that fits your shop.
          </h2>
          <p className="site-lead text-white/75">
            Nothing to pay to start, and nothing to install on a computer. If
            you stop paying, your records are still yours to read and export.
          </p>
        </div>
        <div className="site-glass grid gap-4 p-6">
          {first ? (
            <p>
              <span className="block text-sm text-white/70">
                {first.name} plan
              </span>
              <span className="font-display text-4xl font-bold tracking-tight">
                {first.price === "0" ? "Free" : cedis(first.price)}
              </span>
              {first.price === "0" ? null : (
                <span className="text-sm text-white/70"> a month</span>
              )}
            </p>
          ) : null}
          <Link href="/pricing" className="site-btn site-btn-gold">
            See plans and prices
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/** One last ask, at the foot of a page. */
export function FinalCta() {
  return (
    <section className="site-wrap pb-20 lg:pb-28">
      <div className="site-reveal grid justify-items-center gap-5 rounded-[2rem] border bg-white px-6 py-14 text-center">
        <h2 className="site-title max-w-xl">
          Your shop, in your pocket. Start today.
        </h2>
        <p className="site-lead max-w-lg text-muted-foreground">
          Sign up in two minutes with your phone number. No paperwork before
          your first sale.
        </p>
        <StartActions more={{ href: "/contact", label: "Talk to us" }} />
        {site.appDownloadUrl ? (
          <a
            href={site.appDownloadUrl}
            className="text-sm font-semibold text-primary underline underline-offset-4"
          >
            Already signed up? Get the Android app
          </a>
        ) : null}
      </div>
    </section>
  );
}

/** The home page (UI-SPEC 2.8). */
export function Home({ offers }: { offers: null | SiteOffers }) {
  return (
    <>
      <Hero offers={offers} />
      <Facts />
      <Features />
      <Tour />
      <Steps offers={offers} />
      {offers ? <PricingTeaser offers={offers} /> : null}
      <section className="site-wrap grid gap-10 pb-20 lg:pb-28">
        <SectionHead kicker="Questions" title="What shop owners ask us" />
        <Faq offers={offers} />
      </section>
      <FinalCta />
    </>
  );
}
