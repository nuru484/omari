import type { SiteOffers } from "@omari/core";

import {
  BadgeCheck,
  Check,
  ChevronRight,
  CookingPot,
  MessageSquareText,
  Pill,
  ShoppingBasket,
  Signal,
  Store,
  WifiOff,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { site } from "@/lib/site";

import { Faq } from "./faq";
import { FEATURES } from "./features-data";
import { Glimpse, HeroScene, PayMock, ReportMock, StockMock } from "./mocks";
import { PHOTOS } from "./photos";
import { cheapest, Plans } from "./plans";
import {
  ArrowLink,
  InfoTile,
  Mark,
  SectionHead,
  StartActions,
} from "./site-shell";

const arrive = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** What the trial costs and what follows it, in a line. */
function terms(offers: SiteOffers): string {
  const from = cheapest(offers);
  return `Free for ${String(offers.trialDays)} days${from ? `, then from ${from} a month` : ""}.`;
}

/** Starting from the home page: the number goes with the visitor. */
function QuickStart() {
  return (
    <div className="relative z-10 -mt-5 grid gap-5 rounded-[0.875rem_0.875rem_3.5rem_0.875rem] bg-white p-7 sm:p-10">
      <h2 className="font-display text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
        Open your shop
        <span className="block">
          in <span className="site-accent">two minutes</span>
        </span>
      </h2>
      <p className="site-lead !text-base">
        Give the number you use for mobile money. We text it a code, you name
        your shop, and you sell.
      </p>
      <form
        action={site.start}
        method="get"
        className="grid gap-3 sm:grid-cols-[1fr_auto]"
      >
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          aria-label="Your phone number"
          placeholder="024 123 4567"
          className="min-h-13 rounded-[var(--site-leaf-small)] bg-[var(--site-bg)] px-4 text-base font-medium outline-none placeholder:text-[var(--site-ink)]/45 focus-visible:ring-2 focus-visible:ring-[var(--site-ink)]"
        />
        <button type="submit" className="site-btn site-btn-accent">
          Open my shop
        </button>
      </form>
    </div>
  );
}

function Hero({ offers }: { offers: null | SiteOffers }) {
  return (
    <section className="relative overflow-x-clip pt-4 lg:pt-10">
      <div
        aria-hidden
        className="site-soft absolute inset-x-0 top-0 bottom-32 lg:top-44 lg:left-[max(2rem,calc(50%-36rem))] lg:rounded-tl-[12rem]"
      />
      <div className="site-wrap relative grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="order-2 lg:order-1">
          <div className="relative mx-auto max-w-[27rem] lg:mx-0 lg:ml-8">
            <div
              aria-hidden
              className="absolute -inset-x-8 top-20 bottom-0 rounded-t-full bg-white/50"
            />
            <div className="site-arch site-arrive aspect-[4/5]">
              <Image
                src={PHOTOS.market.src}
                alt={PHOTOS.market.alt}
                fill
                priority
                sizes="(min-width: 1024px) 27rem, 90vw"
                className="object-cover"
              />
            </div>
            {offers ? (
              <p
                className="site-arrive absolute top-[30%] -right-1 grid justify-items-end sm:-right-16"
                style={arrive(4)}
              >
                <span className="rounded-t-2xl bg-[var(--site-accent)] px-4 pt-2.5 pb-1 font-display text-5xl leading-none font-extrabold">
                  {offers.trialDays}
                </span>
                <span className="site-shadow rounded-[1.25rem_0_1.25rem_1.25rem] bg-white px-5 py-3 font-display font-extrabold tracking-wide uppercase">
                  Days free to try
                </span>
              </p>
            ) : null}
            <div
              aria-hidden
              className="site-arrive absolute bottom-10 -left-3 sm:-left-12"
              style={arrive(5)}
            >
              <Glimpse
                className="site-float"
                tone="mint"
                icon={<Check className="size-4" strokeWidth={3} />}
                label="Paid by mobile money"
                value="GHS 146.00"
                detail="MTN, 024 ••• 4567"
              />
            </div>
          </div>
          <QuickStart />
        </div>
        <div className="order-1 grid content-start gap-7 pt-8 lg:order-2 lg:pt-60 lg:pb-24">
          <h1 className="site-display site-arrive" style={arrive(1)}>
            Sell, count stock and take{" "}
            <span className="site-accent">mobile money</span> on your phone.
          </h1>
          <p className="site-lead site-arrive max-w-xl" style={arrive(2)}>
            Omari is the counter, the stock book and the credit book of your
            shop in one app. It works with or without internet, in every shop
            and market stall in Ghana.
          </p>
          <div className="site-arrive" style={arrive(3)}>
            <InfoTile
              white
              icon={Signal}
              label="Customers pay you by"
              value="MTN, Telecel and AT money"
            />
          </div>
          <div
            className="site-arrive grid justify-items-start gap-4"
            style={arrive(4)}
          >
            <ArrowLink>Start free today</ArrowLink>
            <p className="text-[0.9375rem] font-medium opacity-75">
              {offers ? `${terms(offers)} ` : ""}Sign up in two minutes and sell
              today.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

const PROMISES = [
  { icon: WifiOff, text: "Sells with no internet" },
  { icon: MessageSquareText, text: "Receipts by SMS, with no printer" },
  { icon: BadgeCheck, text: "Start now, verify later" },
];

function About() {
  return (
    <section className="site-wrap grid gap-14 py-20 lg:grid-cols-[1fr_1.25fr] lg:gap-10 lg:py-32">
      <div className="site-reveal grid content-center justify-items-start gap-6">
        <Mark />
        <p className="site-kicker">What Omari does</p>
        <h2 className="site-title">
          Everything your shop does in a day,{" "}
          <span className="site-accent">in one app.</span>
        </h2>
        <p className="site-lead max-w-md">
          No exercise books, no calculator, no guessing what is left on the
          shelf.
        </p>
        <ul className="grid gap-4 py-2">
          {PROMISES.map(({ icon: Icon, text }) => (
            <li
              key={text}
              className="flex items-center gap-3.5 font-display text-lg font-bold"
            >
              <Icon
                aria-hidden
                className="site-accent size-7"
                strokeWidth={1.6}
              />
              {text}
            </li>
          ))}
        </ul>
        <Link href="/features" className="site-btn site-btn-accent">
          See all features
          <ChevronRight aria-hidden className="size-4" strokeWidth={3} />
        </Link>
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 sm:pb-14">
        {FEATURES.slice(0, 4).map(({ icon: Icon, lead, title }, index) => (
          <li
            key={title}
            className={`site-card site-card-soft site-lift site-reveal grid content-start gap-4 !p-9 ${index % 2 === 0 ? "sm:translate-y-14" : ""}`}
          >
            <span className="site-icon">
              <Icon aria-hidden className="size-8" strokeWidth={1.4} />
            </span>
            <h3 className="font-display text-2xl font-extrabold tracking-tight">
              {title}
            </h3>
            <p className="leading-relaxed opacity-75">{lead}</p>
            <Link
              href="/features"
              className="mt-2 text-[0.8125rem] font-extrabold tracking-wide uppercase underline-offset-4 hover:underline"
            >
              See more<span className="sr-only"> about {title}</span> →
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TOUR = [
  {
    body: "Show your shop's QR code or let the customer dial your short code. They approve on their own phone, and the sale closes on yours the moment the money lands. No POS machine, and no checking your phone for an SMS that may be fake.",
    kicker: "Get paid",
    mock: <PayMock photo={PHOTOS.shop} />,
    points: [
      "A QR code for your shop, and one for each sale",
      "A short code customers can dial on any phone",
      "Paid to your own wallet, with every payout listed",
    ],
    title: "Mobile money you can trust at the counter",
  },
  {
    body: "Every sale takes stock off the shelf for you. Omari tells you what is running low and what is about to expire, so you reorder in time and stop throwing money away.",
    kicker: "Stay stocked",
    mock: <StockMock photo={PHOTOS.tomatoes} />,
    points: [
      "Receive deliveries, with cost prices and expiry dates",
      "Warnings for what is running low or about to expire",
      "Stocktakes that show what is missing",
    ],
    title: "Know what is on your shelves without counting",
  },
  {
    body: "Open Omari in any browser to see what was sold and by whom, what was paid in cash, mobile money and credit, and what you spent. Even when you are not at the shop.",
    kicker: "Stay in charge",
    mock: <ReportMock />,
    points: [
      "Sales by day, product and member of staff",
      "Expenses beside sales, so you see what is left",
      "Export your records whenever you want them",
    ],
    title: "See your day from anywhere",
  },
];

function Tour() {
  return (
    <section className="bg-white">
      <div className="site-wrap grid gap-20 py-20 lg:gap-28 lg:py-32">
        <SectionHead
          kicker="A day with Omari"
          title="From the first sale"
          accent="to closing time"
        />
        {TOUR.map((step, index) => (
          <div
            key={step.title}
            className="grid items-center gap-10 lg:grid-cols-2 lg:gap-20"
          >
            <div
              className={`site-reveal grid justify-items-start gap-5 ${index % 2 === 0 ? "lg:order-2" : ""}`}
            >
              <p className="site-accent text-sm font-extrabold tracking-[0.08em] uppercase">
                {step.kicker}
              </p>
              <h3 className="site-title !text-[clamp(1.625rem,1.1rem+1.8vw,2.375rem)]">
                {step.title}
              </h3>
              <p className="site-lead">{step.body}</p>
              <ul className="grid gap-3">
                {step.points.map((point) => (
                  <li key={point} className="flex gap-3 font-medium">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[var(--site-accent)]">
                      <Check
                        aria-hidden
                        className="size-3.5"
                        strokeWidth={3.5}
                      />
                    </span>
                    {point}
                  </li>
                ))}
              </ul>
            </div>
            {step.mock}
          </div>
        ))}
      </div>
    </section>
  );
}

const SHOPS = [
  {
    body: "Scan a barcode or tap a name to sell, and know what is left on every shelf.",
    icon: Store,
    title: "Provisions and retail shops",
  },
  {
    body: "An expiry date on every delivery, and a warning before it passes.",
    icon: Pill,
    title: "Pharmacies and chemical shops",
  },
  {
    body: "Sell with no internet, and take mobile money with your own shop code.",
    icon: ShoppingBasket,
    title: "Market traders",
  },
  {
    body: "Quick sales when the queue is long, and the day's total when you close.",
    icon: CookingPot,
    title: "Food sellers",
  },
];

function Shops() {
  return (
    <section className="site-wrap grid gap-14 py-20 lg:py-32">
      <SectionHead
        kicker="Who it is for"
        title="Built for the way"
        accent="Ghana sells"
      >
        Whatever you sell, and wherever you sell it.
      </SectionHead>
      <div className="relative grid lg:grid-cols-[1.1fr_1fr] lg:items-end">
        <ul className="site-reveal relative z-10 order-2 -mt-16 grid gap-7 rounded-[0.875rem_0.875rem_0.875rem_3.5rem] bg-white p-7 sm:p-12 lg:order-1 lg:mt-0 lg:-mr-16 lg:mb-[-3rem]">
          {SHOPS.map(({ body, icon: Icon, title }) => (
            <li key={title} className="flex gap-5">
              <span className="site-icon site-icon-soft">
                <Icon aria-hidden className="size-7" strokeWidth={1.5} />
              </span>
              <div className="grid content-center gap-1">
                <h3 className="font-display text-xl font-extrabold tracking-tight">
                  {title}
                </h3>
                <p className="leading-relaxed opacity-75">{body}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="site-reveal order-1 rounded-[0.875rem_3.5rem_0.875rem_0.875rem] bg-[var(--site-accent)] px-6 pt-6 sm:px-12 sm:pt-12 lg:order-2">
          <div className="site-arch aspect-[5/6] !rounded-b-none">
            <Image
              src={PHOTOS.street.src}
              alt={PHOTOS.street.alt}
              fill
              sizes="(min-width: 1024px) 30rem, 90vw"
              className="object-cover"
            />
          </div>
        </div>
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
    <section className="site-wrap grid gap-x-16 gap-y-12 pt-10 pb-20 lg:grid-cols-[1.15fr_1fr] lg:pt-24 lg:pb-32">
      <div className="site-reveal grid content-start gap-10">
        <h2 className="site-title !leading-[1.25]">
          Open your shop in{" "}
          <span className="site-accent font-display text-[2.2em] leading-[0.8]">
            2
          </span>{" "}
          minutes, and sell today
        </h2>
        <div className="relative pt-16">
          <div
            aria-hidden
            className="site-soft absolute inset-x-0 top-36 bottom-0 rounded-[6rem_0.875rem_0.875rem_0.875rem]"
          />
          <div className="relative mx-auto aspect-[5/4] w-[86%] overflow-hidden rounded-t-[12rem]">
            <Image
              src={PHOTOS.clothes.src}
              alt={PHOTOS.clothes.alt}
              fill
              sizes="(min-width: 1024px) 34rem, 90vw"
              className="object-cover object-top"
            />
          </div>
        </div>
      </div>
      <div className="grid content-start gap-10">
        <div className="site-reveal grid justify-items-start gap-5 rounded-[var(--site-leaf)] bg-white p-8 sm:p-12">
          <h3 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
            <span className="site-accent block">No waiting</span>
            for anyone to approve you
          </h3>
          <p className="site-lead !text-base">
            {offers
              ? `Sell first. Within ${String(offers.verificationDays)} days, send your Ghana Card and a few details from the app so Omari can verify your business. Until then you can take up to GHS ${offers.unverifiedLimitGhs.toLocaleString("en-GH")} by mobile money; cash and credit sales have no limit.`
              : "Sell first, and send your Ghana Card and a few details from the app afterwards, so Omari can verify your business."}
          </p>
          <StartActions />
        </div>
        <ol className="grid gap-7 px-2 sm:px-6">
          {steps.map((step, index) => (
            <li key={step.title} className="site-reveal flex gap-5">
              <span
                aria-hidden
                className="site-tile site-tile-white font-display text-2xl font-extrabold"
              >
                {index + 1}
              </span>
              <div className="grid content-center gap-1.5">
                <h3 className="font-display text-xl font-extrabold tracking-tight">
                  {step.title}
                </h3>
                <p className="leading-relaxed opacity-75">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Pricing({ offers }: { offers: SiteOffers }) {
  return (
    <section className="site-soft rounded-tr-[3rem] lg:rounded-tr-[8rem]">
      <div className="site-wrap grid gap-16 py-20 lg:py-32">
        <SectionHead
          kicker="Pricing"
          title="A plan for every size of shop."
          accent={`${String(offers.trialDays)} days free on all of them`}
        >
          Nothing to pay to start. You pay by mobile money, and your records
          stay yours to read and export whatever happens.
        </SectionHead>
        <Plans offers={offers} />
        <p className="text-center">
          <Link
            href="/pricing"
            className="text-[0.8125rem] font-extrabold tracking-wide uppercase underline-offset-4 hover:underline"
          >
            What every plan includes →
          </Link>
        </p>
      </div>
    </section>
  );
}

/** One last ask, at the foot of a page. */
export function FinalCta() {
  return (
    <section className="site-wrap py-20 lg:py-28">
      <div className="site-ink site-reveal grid items-center gap-x-10 gap-y-14 overflow-hidden rounded-[0.875rem_0.875rem_5rem_0.875rem] px-7 py-14 sm:px-14 lg:grid-cols-[1.2fr_1fr] lg:py-20">
        <div className="grid justify-items-start gap-6">
          <h2 className="site-title max-w-lg">
            Your shop, in your pocket.{" "}
            <span className="site-accent">Start today.</span>
          </h2>
          <p className="site-lead max-w-lg">
            Sign up in two minutes with your phone number. No paperwork before
            your first sale.
          </p>
          <StartActions
            onDark
            more={{ href: "/contact", label: "Talk to us" }}
          />
          {site.appDownloadUrl ? (
            <a
              href={site.appDownloadUrl}
              className="text-sm font-semibold text-white/85 underline underline-offset-4 hover:text-white"
            >
              Already signed up? Get the Android app
            </a>
          ) : null}
        </div>
        <div className="hidden justify-self-center lg:block">
          <HeroScene />
        </div>
      </div>
    </section>
  );
}

/** The home page (UI-SPEC 2.8). */
export function Home({ offers }: { offers: null | SiteOffers }) {
  return (
    <>
      <Hero offers={offers} />
      <About />
      <Tour />
      <Shops />
      <Steps offers={offers} />
      {offers && offers.plans.length > 0 ? <Pricing offers={offers} /> : null}
      <section className="site-wrap grid gap-12 py-20 lg:py-32">
        <SectionHead
          kicker="Questions"
          title="What shop owners"
          accent="ask us first"
        />
        <Faq offers={offers} />
      </section>
      <FinalCta />
    </>
  );
}
