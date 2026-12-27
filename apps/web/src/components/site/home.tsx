import type { SiteOffers } from "@omari/core";

import { faLink, faQrcode, faWallet } from "@fortawesome/free-solid-svg-icons";
import {
  BadgeCheck,
  ChartNoAxesCombined,
  HandCoins,
  MessageSquareText,
  Pill,
  ShoppingBasket,
  Store,
  Users,
  WifiOff,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { site } from "@/lib/site";

import { Carousel } from "./carousel";
import { FEATURES } from "./features-data";
import { Fa } from "./icons";
import { type Cutout, CUTOUTS, PHOTOS, STEP_SCREENS } from "./photos";
import { cheapest } from "./plans";
import { ArrowLink, NextLink, SectionHead } from "./site-shell";
import { StoreButtons } from "./store-buttons";

/** A person cut out of their photograph, standing on a block of colour. */
function Figure({
  className,
  cut,
  priority = false,
  sizes,
}: {
  className: string;
  cut: Cutout;
  priority?: boolean;
  sizes: string;
}) {
  return (
    <Image
      src={cut.src}
      alt={cut.alt}
      priority={priority}
      sizes={sizes}
      className={`absolute object-contain object-bottom ${className}`}
    />
  );
}

/** Starting from the home page: the number goes with the visitor. */
function QuickStart() {
  return (
    <div className="relative bg-white px-5 py-15 lg:rounded-br-[40px] lg:min-h-162 lg:py-25 lg:pr-40 lg:pl-0">
      {/* The box runs to the left edge of the screen, whatever its width. */}
      <div
        aria-hidden
        className="absolute inset-y-0 right-full hidden w-screen bg-white lg:block"
      />
      <h2 className="font-display text-[2rem] leading-[1.4] font-bold lg:text-[2.9375rem]">
        Open
        <span className="block">
          your <span className="site-accent">shop</span> today
        </span>
      </h2>
      <p className="mt-5 text-[1.1875rem] leading-[1.7] text-[#5f5b53]">
        Give the number you use for mobile money, and we text it a code to
        start.
      </p>
      <form
        action={site.start}
        method="get"
        className="mx-auto mt-8 grid max-w-130 gap-6.5 lg:mx-0"
      >
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          aria-label="Your phone number"
          placeholder="Your phone number, like 024 123 4567"
        />
        <button
          type="submit"
          className="site-btn site-btn-sm justify-self-start"
        >
          Open my shop
        </button>
      </form>
    </div>
  );
}

function Hero({ offers }: { offers: null | SiteOffers }) {
  const from = offers ? cheapest(offers) : null;
  return (
    <section className="relative lg:pb-3">
      <div
        aria-hidden
        className="absolute inset-x-0 top-50 bottom-60 rounded-tl-[60px] bg-[var(--site-ink)] lg:top-61 lg:bottom-44 lg:left-[max(2.5rem,calc(50%-42.5rem))] lg:rounded-tl-[100px]"
      />
      <div className="site-wrap relative grid max-lg:!w-full lg:grid-cols-2">
        <div className="relative h-88 lg:h-180">
          <div
            aria-hidden
            className="absolute inset-0 -left-40 overflow-hidden lg:-right-10"
          >
            <span className="absolute top-36 left-[min(50%+1rem,100%-15.5rem)] block aspect-square w-60 rounded-full bg-[var(--site-accent)] lg:top-73 lg:left-50 lg:w-[min(38rem,100%-13rem)]" />
          </div>
          <Figure
            cut={CUTOUTS.owner}
            priority
            sizes="(min-width: 1024px) 40rem, 20rem"
            className="bottom-0 left-[44%] h-[19rem] w-auto max-w-none -translate-x-1/2 lg:left-[40%] lg:h-[40rem]"
          />
          {offers ? (
            <p className="absolute top-52 right-4 grid justify-items-end font-display font-bold lg:top-77 lg:-right-5.5">
              <span className="rounded-[10px_30px_0_0] bg-[var(--site-accent)] px-4 pt-2 pb-1.5 text-3xl leading-[1.4] lg:text-5xl lg:leading-[1.4]">
                {offers.trialDays}
              </span>
              <span className="rounded-[10px_0_10px_30px] bg-white px-4 py-2 text-sm leading-[1.4] uppercase lg:px-6 lg:py-3 lg:text-xl lg:leading-[1.4]">
                Days free to try
              </span>
            </p>
          ) : null}
        </div>
        <div className="site-dark site-accents row-span-2 grid content-start px-5 text-white pt-14 pb-12 lg:pt-123.5 lg:pr-0 lg:pl-17.5">
          <h1 className="site-hero-title">
            Sell, count stock and take{" "}
            <span className="site-accent">mobile money</span>
          </h1>
          <p className="site-lead mt-8 max-w-118">
            Omari runs your shop from your phone, with or without internet, in
            every shop and market stall in Ghana.
          </p>
          <div className="mt-9 flex items-center gap-6">
            <span className="grid size-14.5 shrink-0 place-items-center rounded-[6px] bg-white text-xl">
              <Fa icon={faWallet} className="text-[var(--site-ink)]" />
            </span>
            <p className="grid gap-1.5 text-left leading-none uppercase">
              <span className="site-accent text-[1.0625rem] font-semibold">
                Get paid by
              </span>
              <span className="text-lg leading-tight font-bold opacity-80 sm:text-[1.3125rem]">
                MTN / Telecel / AT money
              </span>
            </p>
          </div>
          <div className="mt-7.5">
            <ArrowLink>Start free today</ArrowLink>
          </div>
          {offers ? (
            <p className="mt-5 text-white/70">
              Free for {offers.trialDays} days
              {from ? `, then from ${from} a month` : ""}.
            </p>
          ) : null}
          <StoreButtons className="mt-8" />
        </div>
        <QuickStart />
      </div>
    </section>
  );
}

const PROMISES = [
  { icon: WifiOff, text: "Sells with no internet" },
  { icon: MessageSquareText, text: "Receipts by SMS" },
  { icon: BadgeCheck, text: "Start now, verify later" },
];

function BulletList({
  items,
}: {
  items: { icon: typeof Store; text: string }[];
}) {
  return (
    <ul className="grid gap-4.5">
      {items.map(({ icon: Icon, text }) => (
        <li
          key={text}
          className="flex items-center gap-2.5 text-lg leading-7 font-semibold"
        >
          <Icon
            aria-hidden
            className="site-accent size-8 opacity-80"
            strokeWidth={1.2}
          />
          {text}
        </li>
      ))}
    </ul>
  );
}

function About() {
  const [selling, money, stock] = FEATURES;
  const cards = [
    { at: "lg:col-start-3 lg:row-start-1", feature: selling },
    { at: "lg:col-start-2 lg:row-start-2", feature: money },
    { at: "lg:col-start-3 lg:row-start-2", feature: stock },
  ];
  return (
    <section className="site-wrap grid gap-5 max-lg:pt-3 lg:grid-cols-3 lg:grid-rows-[auto_auto]">
      <div className="max-lg:mb-10 max-lg:grid lg:col-span-2 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:pt-26.5 lg:pl-2.5">
        <p className="site-kicker">What Omari does</p>
        <h2 className="site-title mt-5 max-w-215">
          Everything Your Shop Does In A Day, In One App.
        </h2>
        <div className="mt-5 grid justify-items-start gap-12 lg:max-w-105">
          <p className="site-lead">
            No exercise books, no calculator, and no guessing what is left on
            the shelf.
          </p>
          <BulletList items={PROMISES} />
          <NextLink href="/features">See all features</NextLink>
        </div>
      </div>
      {cards.map(({ at, feature }) =>
        feature ? (
          <Link
            key={feature.title}
            href="/features"
            className={`site-service lg:min-h-98 max-sm:!px-8 ${at}`}
          >
            <span className="site-spot">
              <feature.icon aria-hidden strokeWidth={1.2} />
            </span>
            <h3 className="mt-5 font-display text-[1.625rem] leading-[1.4] font-bold">
              {feature.title}
            </h3>
            <p className="mt-2 text-lg leading-[1.6] text-[#55514a]">
              {feature.lead}
            </p>
            <span className="site-more mt-7.5">See more →</span>
          </Link>
        ) : null,
      )}
    </section>
  );
}

const DAY = [
  {
    body: "Show your shop's QR code, or let the customer dial your short code. They approve on their own phone, and the sale closes on yours the moment the money lands.",
    icon: HandCoins,
    name: "Get paid",
    note: "Every network",
    title: ["Mobile Money", "You Can", "Trust"],
  },
  {
    body: "Every sale takes stock off the shelf for you. Omari tells you what is running low and what is about to expire, so you reorder in time.",
    icon: ShoppingBasket,
    name: "Stay stocked",
    note: "Every shelf",
    title: ["Know What Is", "Left Without", "Counting"],
  },
  {
    body: "Open Omari in any browser to see what was sold and by whom, what was paid how, and what you spent. Even when you are not at the shop.",
    icon: ChartNoAxesCombined,
    name: "Stay in charge",
    note: "From anywhere",
    title: ["See Your", "Day From", "Anywhere"],
  },
];

function Day() {
  return (
    <section className="pt-22 lg:pt-45">
      <SectionHead
        stacked
        kicker="A day with Omari"
        title="From The First Sale"
        accent="To Closing Time"
      />
      <div className="site-wrap relative mt-12 grid grid-cols-[minmax(0,1fr)] lg:mt-20 lg:grid-cols-2">
        <div className="relative rounded-[10px_10px_10px_50px] bg-white px-7 pt-14 pb-8 sm:px-15 lg:mt-45 lg:min-h-140 lg:rounded-[10px_0_10px_50px] lg:px-27.5 lg:pt-27.5 lg:pb-12">
          <Carousel
            label="A day with Omari"
            names={DAY.map(({ name }) => name)}
            itemClassName="w-full"
            dotsClassName="mt-8 justify-end"
          >
            {DAY.map(({ body, icon: Icon, name, note, title }) => (
              <article key={name}>
                <h3 className="font-display text-[1.75rem] leading-[1.4] font-bold lg:text-4xl lg:leading-[1.4]">
                  {title[0]}{" "}
                  <span className="lg:block">
                    {title[1]} <span className="site-accent">{title[2]}</span>
                  </span>
                </h3>
                <p className="site-text mt-3">{body}</p>
                <div className="mt-10 flex items-center gap-5">
                  <span className="grid size-20 shrink-0 place-items-center rounded-full bg-[var(--site-bg)]">
                    <Icon
                      aria-hidden
                      className="site-accent size-9"
                      strokeWidth={1.4}
                    />
                  </span>
                  <p className="text-lg leading-snug font-bold">
                    {name}
                    <span className="site-accent-small block text-base font-normal">
                      {note}
                    </span>
                  </p>
                </div>
              </article>
            ))}
          </Carousel>
        </div>
        <div className="relative mt-24 h-90 rounded-[10px_50px_10px_10px] bg-[var(--site-accent)] max-lg:mx-auto max-lg:w-full max-lg:max-w-lg sm:h-115 lg:mt-19 lg:mb-25 lg:h-141.5 xl:mb-8 xl:h-160 lg:rounded-[10px_50px_0_10px]">
          {/* The photograph stops at his shoulders, so he fills the panel from side to side. */}
          <div className="absolute inset-x-0 -top-[24%] bottom-0 overflow-hidden rounded-b-[10px] lg:rounded-br-none">
            <Image
              src={CUTOUTS.trust.src}
              alt={CUTOUTS.trust.alt}
              sizes="(min-width: 1024px) 42rem, 32rem"
              className="size-full object-cover object-top"
            />
          </div>
        </div>
        {/* On the seam between the two. */}
        <span
          aria-hidden
          className="absolute top-80 left-1/2 hidden size-47 -translate-x-1/2 place-items-center rounded-full bg-[rgb(240_163_10/0.35)] lg:grid"
        >
          <span className="grid size-27.5 place-items-center rounded-full bg-[var(--site-ink)] text-[var(--site-accent)] text-[2.75rem]">
            <Fa icon={faQrcode} />
          </span>
        </span>
      </div>
    </section>
  );
}

const STEPS = [
  {
    body: "Your phone number, the code we text you, and a password.",
    icon: MessageSquareText,
    title: "Create your account",
  },
  {
    body: "Its name, what you sell, and the network your number is on.",
    icon: Store,
    title: "Name your shop",
  },
  {
    body: "Add your products and make your first sale. Nothing waits on us.",
    icon: ShoppingBasket,
    title: "Start selling",
  },
];

/** What the second and third of the app's screens show. */
const STEP_ALTS = [
  "Naming the shop in the Omari app",
  "Making a sale in the Omari app",
];

function Start({ offers }: { offers: null | SiteOffers }) {
  return (
    <section className="site-wrap grid pt-24 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)] lg:pt-47 lg:pr-0">
      <h2 className="site-title lg:col-start-1 lg:row-start-1 lg:pl-10 lg:!leading-[1.75]">
        Open Your Shop In{" "}
        <span className="site-accent text-[1.8em] leading-none">2</span> Minutes
        And Sell Today
      </h2>
      <div className="relative mt-28 h-90 rounded-[50px_10px_0_10px] bg-[var(--site-soft)] max-lg:ml-6 lg:col-start-1 lg:row-start-1 lg:mt-76.5 lg:ml-13.5 lg:h-160 xl:h-223 lg:rounded-[50px_0_10px_10px]">
        {/* The phone in her hand goes through the steps the list beside her gives. */}
        <div className="absolute bottom-0 left-1/2 aspect-[1460/2046] h-[108%] -translate-x-1/2 lg:h-auto lg:w-full xl:h-[112%] xl:w-auto">
          <Image
            src={CUTOUTS.steps.src}
            alt={CUTOUTS.steps.alt}
            sizes="(min-width: 1024px) 45rem, 18rem"
            className="size-full"
          />
          {STEP_SCREENS.map((screen, at) => (
            <span
              key={screen.src}
              className={`site-step site-step-${String(at + 2)} absolute top-[35.924%] left-[81.918%] w-[16.096%]`}
            >
              <Image
                src={screen}
                alt={STEP_ALTS[at] ?? ""}
                unoptimized
                className="h-auto w-full"
              />
            </span>
          ))}
        </div>
      </div>
      <div className="lg:col-start-2 lg:row-start-1">
        <div className="grid justify-items-start rounded-[0_0_50px_10px] bg-white px-7 py-12 lg:rounded-[10px_10px_50px_0] lg:p-20">
          <h3 className="font-display text-[2rem] leading-[1.4] font-bold">
            <span className="site-accent block">No Waiting</span>
            For Approval
          </h3>
          <p className="mt-5 text-lg leading-[1.7] text-[rgb(26_26_26/0.8)]">
            {offers
              ? `Sell first. Within ${String(offers.verificationDays)} days, send your Ghana Card from the app so Omari can verify your business.`
              : "Sell first, and send your Ghana Card from the app afterwards, so Omari can verify your business."}
          </p>
          <div className="mt-8 w-full">
            <NextLink>Start free</NextLink>
          </div>
        </div>
        <div className="grid justify-items-center px-2 pt-18 max-lg:text-center lg:justify-items-start lg:pl-20">
          <h3 className="font-display text-[1.4375rem] leading-[1.4] font-bold">
            Three steps
            <span className="block">to your first sale.</span>
          </h3>
          <p className="mt-4 text-[1.0625rem] leading-[1.7] text-[rgb(26_26_26/0.65)]">
            Sign up on this site or in the app. Selling is done in the app on
            your Android phone.
          </p>
          <ol className="mt-10 grid gap-11">
            {STEPS.map(({ body, icon: Icon, title }) => (
              <li
                key={title}
                className="flex gap-6.5 max-lg:flex-col max-lg:items-center"
              >
                <Icon
                  aria-hidden
                  className="site-accent size-20 shrink-0"
                  strokeWidth={0.9}
                />
                <div>
                  <h4 className="site-heading">{title}</h4>
                  <p className="site-text">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Facts({ offers }: { offers: null | SiteOffers }) {
  const facts = [
    {
      body: "Your customers pay by MTN, Telecel or AT money, from any phone.",
      figure: "3",
      title: "Mobile money networks",
    },
    {
      body: "Cash and credit sales are kept on your phone and sent later.",
      figure: "0",
      title: "Internet needed to sell",
    },
    offers
      ? {
          body: "Try everything with your own products and your own customers.",
          figure: String(offers.trialDays),
          title: "Days free",
        }
      : {
          body: "Your number, a password and your shop's name.",
          figure: "2",
          title: "Minutes to sign up",
        },
  ];
  return (
    <section className="pt-24 lg:pt-39">
      <SectionHead
        stacked
        kicker="Made for Ghana"
        title="Built For The Way"
        accent="Ghana Sells"
      />
      <div className="site-wrap mt-12 grid gap-x-9 gap-y-14 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] xl:grid-cols-[34rem_1fr]">
        <div className="lg:pl-2.5">
          <h3 className="font-display text-[2rem] leading-[1.4] font-bold">
            What Your Shop
            <span className="block">Gets From Omari</span>
          </h3>
          <dl className="mt-12 grid gap-8 lg:gap-7.5">
            {facts.map(({ body, figure, title }) => (
              <div key={title} className="flex items-center gap-7">
                <dd className="site-accent relative isolate w-37 shrink-0 text-center font-display text-[4.25rem] leading-[2] font-bold">
                  <span
                    aria-hidden
                    className="absolute top-1/2 right-0 -z-10 size-22.5 -translate-y-1/2 rounded-full bg-white"
                  />
                  {figure}
                </dd>
                <dt className="site-heading">
                  {title}
                  <span className="block font-sans text-sm leading-[1.7] font-normal text-[#5f5b53]">
                    {body}
                  </span>
                </dt>
              </div>
            ))}
          </dl>
        </div>
        <div className="relative h-100 rounded-[6px_6px_60px_6px] bg-[var(--site-accent)] lg:h-175 xl:w-143.5">
          <Figure
            cut={CUTOUTS.app}
            sizes="(min-width: 1024px) 40rem, 24rem"
            // The sleeve runs to the edge of the photograph: so it does here.
            className="right-0 bottom-0 h-auto w-full max-w-[28rem] lg:max-w-none"
          />
          <p className="absolute right-3 bottom-3 grid justify-items-end text-sm font-semibold uppercase lg:top-49 lg:right-0 lg:bottom-auto lg:text-lg xl:-right-20.5 xl:text-[1.375rem]">
            <span className="grid h-13 w-15 place-items-center rounded-[6px_14px_0_0] bg-[var(--site-ink)] text-[var(--site-accent)] lg:h-18 lg:w-20.5">
              <Users
                aria-hidden
                className="size-10 lg:size-12"
                strokeWidth={1.3}
              />
            </span>
            <span className="rounded-[6px_0_6px_20px] bg-white px-4 py-3 whitespace-nowrap shadow-[0_15px_30px_rgb(26_26_26/0.15)] xl:px-7 xl:py-4">
              We are for <span className="site-accent">shops</span>
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}

const SHOPS = [
  {
    body: "Scan a barcode or tap a name to sell, and know what is left on every shelf.",
    focus: "50% 30%",
    kind: "Retail",
    photo: PHOTOS.fruit,
    title: "Provisions and retail shops",
  },
  {
    body: "Sell with no internet, and take mobile money with your own shop code.",
    focus: "50% 38%",
    kind: "Market",
    photo: PHOTOS.market,
    title: "Market traders",
  },
  {
    body: "Quick sales when the queue is long, and the day's total when you close.",
    focus: "50% 40%",
    kind: "Food",
    photo: PHOTOS.tomatoes,
    title: "Food sellers",
  },
  {
    body: "Sell a plate or a pie, and let its recipe take what went into it out of stock.",
    focus: "50% 45%",
    kind: "Eateries",
    photo: PHOTOS.pair,
    title: "Bakeries and chop bars",
  },
];

function Shops() {
  return (
    <section className="relative pt-24 lg:pt-37 lg:pb-25">
      <div
        aria-hidden
        className="absolute top-34 right-0 bottom-71 left-[max(30.5rem,calc(50%-14.5rem))] hidden rounded-[10px_0_0_50px] bg-[var(--site-soft)] lg:block"
      />
      <div className="site-wrap relative grid gap-12 max-lg:!mr-0 max-lg:!w-auto max-lg:!ml-5 lg:grid-cols-[33.5rem_minmax(0,1fr)] lg:gap-0">
        <div className="max-lg:mr-5 max-lg:grid lg:pl-2.5">
          <p className="site-kicker">Who it is for</p>
          <h2 className="site-title relative z-10 mt-4 lg:w-140">
            Whatever You Sell, And
            <span className="site-accent block">Wherever You Sell</span>
          </h2>
          <p className="site-lead mt-4 max-w-105">
            Omari fits a table at the market as well as a shop with several
            branches.
          </p>
          <div className="mt-12 mb-12">
            <BulletList
              items={[
                { icon: Store, text: "Provisions" },
                { icon: Pill, text: "Pharmacies" },
                { icon: ShoppingBasket, text: "Market stalls" },
                { icon: HandCoins, text: "Food sellers" },
              ]}
            />
          </div>
          <NextLink href="/pricing">See the plans</NextLink>
        </div>
        <div className="min-w-0 max-lg:rounded-[10px_0_0_50px] max-lg:bg-[var(--site-soft)] max-lg:pt-12 max-lg:pb-4 max-lg:pl-5 lg:-mr-[max(2.5rem,calc(50vw-42.5rem))] lg:pt-29">
          <p className="border-l border-[var(--site-accent)] py-1 pl-7.5 max-lg:ml-5 lg:ml-6">
            One app for the counter, the shelf
            <span className="block">and the credit book.</span>
          </p>
          <Carousel
            label="Kinds of shop"
            names={SHOPS.map(({ title }) => title)}
            rowClassName="site-reel-row"
            itemClassName="w-[min(21.25rem,80vw)]"
            dotsClassName="mt-6"
          >
            {SHOPS.map(({ body, focus, kind, photo, title }) => (
              <Link
                key={title}
                href="/features"
                className="site-post flex h-full flex-col rounded-[10px_10px_40px_10px] bg-white"
              >
                <span className="relative block aspect-[340/208] overflow-hidden rounded-t-[10px]">
                  <Image
                    src={photo.src}
                    alt={photo.alt}
                    fill
                    sizes="22rem"
                    className="object-cover"
                    style={{ objectPosition: focus }}
                  />
                </span>
                <span className="flex flex-1 flex-col px-8 pt-12 pb-9 sm:px-12.5">
                  <span className="site-accent-small text-xs">{kind}</span>
                  <span className="mt-1.5 font-display text-xl leading-[1.4] font-bold">
                    {title}
                  </span>
                  <span className="mt-2 text-[0.9375rem] leading-[1.6] text-[#5f5b53]">
                    {body}
                  </span>
                  <span className="mt-auto flex justify-end pt-9">
                    <span className="site-more flex items-center gap-1.5 border-l border-[var(--site-accent)] py-0.5 pl-4 !text-xs !font-normal">
                      <Fa icon={faLink} /> Read more
                    </span>
                  </span>
                </span>
              </Link>
            ))}
          </Carousel>
        </div>
      </div>
    </section>
  );
}

/** The public home page (UI-SPEC 2.8). */
export function Home({ offers }: { offers: null | SiteOffers }) {
  return (
    <>
      <Hero offers={offers} />
      <About />
      <Day />
      <Start offers={offers} />
      <Facts offers={offers} />
      <Shops />
    </>
  );
}
