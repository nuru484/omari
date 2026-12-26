import type { SiteContact, SiteOffers } from "@omari/core";

import {
  faCheck,
  faCircleQuestion,
  faEnvelope,
  faEnvelopeOpen,
  faLocationDot,
  faPhoneVolume,
  faMobileScreen,
} from "@fortawesome/free-solid-svg-icons";
import {
  Compass,
  HeartHandshake,
  Lock,
  MessageCircle,
  Telescope,
  WifiOff,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { PAGES } from "@/lib/site";

import { ContactComposer } from "./contact-composer";
import { Faq } from "./faq";
import { FEATURES } from "./features-data";
import { Fa } from "./icons";
import { PHOTOS } from "./photos";
import { Plans } from "./plans";
import { Cover, FinalCta, NextLink, SectionHead } from "./site-shell";

const DOES = [
  "Sells offline",
  "Mobile money",
  "Stock and expiry",
  "Credit book",
  "SMS receipts",
  "Staff and branches",
];

/*
 * DRAFT (25 December 2026): the mission, the vision and what Omari holds to
 * were written from what the product does, for the client to approve or
 * replace. No figure, date or name here is a claim about the company.
 */
const PURPOSE = [
  {
    body: "To give every shop in Ghana, from a table at the market to a chain of branches, one simple tool that sells, counts the stock, keeps the credit book and takes mobile money.",
    icon: Compass,
    title: "Our mission",
  },
  {
    body: "A Ghana where every trader knows what they sold, what is left and who owes them, and where being paid by phone is as easy and as sure as being paid in cash.",
    icon: Telescope,
    title: "Our vision",
  },
];

const VALUES = [
  {
    body: "Omari never asks for your mobile money PIN. Your customers approve payments on their own phones.",
    icon: Lock,
    title: "Your PIN is yours",
  },
  {
    body: "Your sales, stock and customers belong to you, to read and export at any time.",
    icon: HeartHandshake,
    title: "So are your records",
  },
  {
    body: "The network goes and the light goes. Cash and credit sales carry on all the same.",
    icon: WifiOff,
    title: "Made for real days",
  },
  {
    body: "Every screen says what it does in words a busy shopkeeper uses.",
    icon: MessageCircle,
    title: "Plain words",
  },
];

/** A white card with a big line icon, as the reference's services are. */
function IconCard({
  body,
  icon: Icon,
  title,
}: {
  body: string;
  icon: typeof Lock;
  title: string;
}) {
  return (
    <li className="site-card p-8 xl:p-11">
      <Icon aria-hidden className="site-zoom size-20" strokeWidth={1.5} />
      <h3 className="site-accent mt-10 font-display text-[1.75rem] leading-[1.4] font-bold">
        {title}
      </h3>
      <p className="mt-3 leading-8 text-[#5f5b53]">{body}</p>
    </li>
  );
}

/** Who Omari is for, what it is trying to do, and what it holds to. */
export function AboutPage({ offers }: { offers: null | SiteOffers }) {
  const facts = [
    { figure: "3", label: "Mobile money networks" },
    { figure: "0", label: "Internet needed to sell" },
    { figure: "2", label: "Minutes to sign up" },
    offers
      ? { figure: String(offers.trialDays), label: "Days free to try" }
      : { figure: "1", label: "App for the whole shop" },
  ];
  return (
    <>
      <Cover path="/about" title="About" />
      <section className="site-wrap grid items-center gap-x-5 gap-y-14 pt-16 pb-14 lg:grid-cols-2 lg:px-2.5 lg:pt-35">
        <div>
          <h2 className="site-title lg:!text-[2.625rem]">
            Get to know us <span className="site-accent">better</span>
          </h2>
          <p className="site-text mt-6 text-lg lg:pr-6">
            Omari is a sales, stock and mobile money app made for shops in
            Ghana. It replaces the exercise book, the calculator and the
            guesswork with the phone already in your pocket. You ring up a sale,
            the stock counts itself down, and the money reaches your own mobile
            money wallet. It works when the internet does not, and it keeps the
            name of everyone who sells and everyone who owes.
          </p>
          <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:pl-2.5">
            {DOES.map((line) => (
              <li
                key={line}
                className="flex items-center gap-4 text-lg font-bold"
              >
                <span className="site-tile site-tile-ink">
                  <Fa icon={faCheck} />
                </span>
                {line}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative lg:pb-7.5">
          <Image
            src={PHOTOS.shop.src}
            alt={PHOTOS.shop.alt}
            sizes="(min-width: 1024px) 42rem, 90vw"
            className="aspect-square w-full rounded-[10px_10px_50px_10px] object-cover object-[50%_20%]"
          />
          <div className="rounded-[10px_10px_50px_10px] bg-[var(--site-accent)] px-10 py-7.5 shadow-[0_11px_55px_-8px_rgb(12_12_12/0.27)] max-lg:relative max-lg:mx-5 max-lg:-mt-16 lg:absolute lg:bottom-0 lg:-left-12.5 lg:w-88 lg:pr-8 lg:pl-12.5">
            <h3 className="site-heading">
              Built Just For
              <span className="block">Shops In Ghana</span>
            </h3>
            <p className="mt-2 leading-8">
              Cedis, mobile money and the way you already sell.
            </p>
          </div>
        </div>
      </section>
      <div className="site-wrap">
        <hr className="border-[rgb(26_26_26/0.06)]" />
      </div>
      <section className="site-wrap grid items-center gap-x-20 gap-y-14 pt-14 pb-24 lg:grid-cols-2 lg:px-2.5 lg:pt-25 lg:pb-43">
        <div className="relative">
          <Image
            src={PHOTOS.fruit.src}
            alt={PHOTOS.fruit.alt}
            sizes="(min-width: 1024px) 42rem, 90vw"
            className="aspect-square w-full rounded-[10px_10px_50px_10px] object-cover"
          />
          <p className="absolute bottom-6 left-4 flex items-center sm:bottom-9 sm:left-9">
            <span className="z-10 grid size-22 place-items-center rounded-[10px_10px_40px_10px] bg-[var(--site-accent)] text-[2.25rem] sm:size-28">
              <Fa icon={faMobileScreen} />
            </span>
            <span className="-ml-3 rounded-[10px_10px_40px_10px] bg-white py-3.5 pr-8 pl-7 text-[rgb(26_26_26/0.8)] sm:pr-10 sm:text-lg">
              <span className="block text-lg leading-snug font-bold text-[var(--site-ink)] sm:text-[1.4375rem]">
                Works offline
              </span>
              Sell now, sync later
            </span>
          </p>
        </div>
        <div>
          <h2 className="site-title lg:!text-[2.625rem]">
            Mission <span className="site-accent">and Vision</span>
          </h2>
          <ul className="mt-8 grid gap-9">
            {PURPOSE.map(({ body, icon: Icon, title }) => (
              <li key={title} className="site-reach flex gap-5 sm:gap-6.5">
                <span className="site-tile site-tile-solid size-15">
                  <Icon aria-hidden className="size-7" strokeWidth={1.8} />
                </span>
                <div>
                  <h3 className="site-heading">{title}</h3>
                  <p className="site-text mt-1 text-lg">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="site-shade site-dark site-accents">
        <Image src={PHOTOS.tomatoes.src} alt="" fill sizes="100vw" />
        <div className="site-wrap grid justify-items-center pb-24 lg:pb-37">
          <h2 className="-mt-12.5 rounded-[10px_10px_40px_10px] bg-[var(--site-accent)] px-10 py-6 text-center text-[var(--site-ink)] font-display text-3xl leading-[1.4] font-bold sm:px-12.5 lg:text-4xl lg:leading-[1.4]">
            Omari in figures
          </h2>
          <p className="mt-14 text-center text-xl leading-[1.7] text-[#c4c0b7]">
            What a shop gets from its first day, whatever it sells.
          </p>
          <dl className="mt-12 grid w-full gap-x-5 gap-y-12 sm:grid-cols-2 lg:mt-15 lg:grid-cols-4">
            {facts.map(({ figure, label }) => (
              <div
                key={label}
                className="flex flex-col-reverse gap-8 text-center"
              >
                <dt className="rounded-[6px_6px_20px_6px] bg-white px-3 py-2.5 text-lg text-black xl:text-xl">
                  {label}
                </dt>
                <dd className="text-[6.25rem] leading-[1.1] font-light">
                  {figure}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section className="site-wrap pt-24 pb-4 lg:px-2.5 lg:pt-35">
        <SectionHead
          kicker="What we hold to"
          title="How We Treat"
          accent="Your Shop"
        />
        <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:mt-20 xl:grid-cols-4">
          {VALUES.map((value) => (
            <IconCard key={value.title} {...value} />
          ))}
        </ul>
      </section>
    </>
  );
}

const PROCESS = [
  {
    body: "Your phone number, the code we text you, and a password.",
    title: "Create your account",
  },
  {
    body: "Its name, what you sell, and the network your number is on.",
    title: "Name your shop",
  },
  {
    body: "Add your products, and make your first sale the same day.",
    title: "Start selling",
  },
];

/** Every feature, by the part of the shop it serves. */
export function FeaturesPage() {
  return (
    <>
      <Cover path="/features" title="Features" />
      <section className="site-wrap relative z-10 -mb-15 pt-16 lg:px-2.5 lg:pt-28">
        <SectionHead
          kicker="Our features"
          title="Everything Your"
          accent="Shop Needs"
        />
        <ul className="mt-14 grid items-start gap-5 sm:grid-cols-2 lg:mt-20 xl:grid-cols-4">
          {FEATURES.slice(0, 4).map(({ icon, lead, title }) => (
            <IconCard key={title} body={lead} icon={icon} title={title} />
          ))}
        </ul>
      </section>
      <section className="site-shade site-dark site-accents">
        <Image src={PHOTOS.market.src} alt="" fill sizes="100vw" />
        <div className="site-wrap pt-38 pb-52 text-center">
          <h2 className="site-title lg:!text-5xl lg:!leading-[1.4]">
            How A Shop <span className="site-accent">Starts On</span> Omari
          </h2>
          <ol className="relative mt-16 grid gap-16 md:grid-cols-3 lg:mt-29">
            <span
              aria-hidden
              className="absolute top-22.5 right-1/6 left-1/6 hidden border-t border-[var(--site-accent)]/60 md:block"
            />
            {PROCESS.map(({ body, title }, index) => (
              <li key={title} className="relative grid justify-items-center">
                <span
                  aria-hidden
                  className={`grid size-36 place-items-center rounded-[10px_10px_40px_10px] text-6xl lg:size-46 ${index === 0 ? "text-[var(--site-ink)] bg-white" : "bg-[var(--site-accent)] text-[var(--site-ink)]"}`}
                >
                  0{index + 1}
                </span>
                <h3 className="site-heading mt-11">{title}</h3>
                <p className="mt-4 max-w-70 text-[#c4c0b7] italic">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <div className="relative z-10 -mt-25">
        <FinalCta />
      </div>
      <section className="site-wrap pt-24 lg:px-2.5 lg:pt-37">
        <SectionHead
          kicker="In detail"
          title="Every Part Of"
          accent="The Shop"
        />
        <ul className="mt-14 grid gap-5 md:grid-cols-2 lg:mt-20">
          {FEATURES.map(({ icon: Icon, lead, points, title }) => (
            <li
              key={title}
              className="site-service !justify-items-stretch max-sm:!p-7"
            >
              <span className="site-spot">
                <Icon aria-hidden strokeWidth={1.2} />
              </span>
              <h3 className="mt-5 font-display text-[1.625rem] leading-[1.4] font-bold">
                {title}
              </h3>
              <p className="mt-1 text-lg leading-[1.6] text-[#55514a]">
                {lead}
              </p>
              <ul className="mt-7 grid gap-3.5">
                {points.map((point) => (
                  <li key={point} className="flex gap-3.5">
                    <span className="mt-0.5 grid size-6.5 shrink-0 place-items-center rounded-[4px_4px_10px_4px] bg-[var(--site-ink)] text-xs text-[var(--site-accent)]">
                      <Fa icon={faCheck} />
                    </span>
                    {point}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

const INCLUDED = [
  "Cash, mobile money and credit sales",
  "Selling with no internet",
  "Stock, deliveries and expiry dates",
  "Customers and the credit book",
  "Reports on your phone and in a browser",
  "Your records, to export at any time",
];

/** The plans as the console has them; the page states no price of its own. */
export function PricingPage({ offers }: { offers: null | SiteOffers }) {
  return (
    <>
      <Cover path="/pricing" title="Pricing" />
      <section className="site-wrap pt-16 lg:px-2.5 lg:pt-28">
        <SectionHead
          kicker="Our plans"
          title={
            offers
              ? `Free For ${String(offers.trialDays)} Days,`
              : "Start Free,"
          }
          accent="Then Choose"
        >
          Try everything with your own products and your own customers. You pay
          nothing until the trial ends, and then you pay by mobile money.
        </SectionHead>
        <div className="mt-14 lg:mt-22">
          {offers && offers.plans.length > 0 ? (
            <Plans offers={offers} />
          ) : (
            <div className="site-plan mx-auto grid max-w-xl justify-items-center gap-5 p-10 text-center">
              <h3 className="site-heading">Prices are on their way</h3>
              <p className="site-text">
                We could not load the plans just now. Start free today, or ask
                us and we will tell you what each plan costs.
              </p>
              <NextLink href="/contact">Ask us</NextLink>
            </div>
          )}
        </div>
      </section>
      <section className="site-wrap grid items-center gap-x-5 gap-y-14 pt-24 pb-20 lg:grid-cols-2 lg:px-2.5 lg:pt-37 lg:pb-30">
        <div>
          <h2 className="site-title lg:!text-[2.625rem]">
            Every plan <span className="site-accent">includes</span>
          </h2>
          <p className="site-text mt-6 max-w-150 text-lg">
            Plans differ only in how many branches, staff and phones your
            business may have, and you can move between them as you grow.
          </p>
          <ul className="mt-12 grid gap-4">
            {INCLUDED.map((line) => (
              <li
                key={line}
                className="flex items-center gap-4 text-lg font-bold"
              >
                <span className="site-tile site-tile-ink">
                  <Fa icon={faCheck} />
                </span>
                {line}
              </li>
            ))}
          </ul>
        </div>
        <Image
          src={PHOTOS.market.src}
          alt={PHOTOS.market.alt}
          sizes="(min-width: 1024px) 42rem, 90vw"
          className="aspect-square w-full rounded-[10px_10px_50px_10px] object-cover object-[50%_35%]"
        />
      </section>
      <FinalCta />
    </>
  );
}

/** A small orange tile and what follows it. */
function TileHead({
  icon,
  note,
  title,
}: {
  icon: Parameters<typeof Fa>[0]["icon"];
  note: string;
  title: string;
}) {
  return (
    <div className="site-reach flex items-center gap-5">
      <span className="site-tile site-tile-solid size-15 text-2xl">
        <Fa icon={icon} />
      </span>
      <h2 className="font-display text-xl leading-[1.4] font-bold">
        {title}
        <span className="block font-sans text-base font-normal text-[#5f5b53]">
          {note}
        </span>
      </h2>
    </div>
  );
}

/** What shop owners ask, and a way to ask something else. */
export function FaqPage({
  contact: { email, whatsapp },
  offers,
}: {
  contact: SiteContact;
  offers: null | SiteOffers;
}) {
  return (
    <>
      <Cover path="/faq" title="FAQ" />
      <section className="site-wrap grid gap-x-10 gap-y-14 pt-16 lg:grid-cols-[27rem_minmax(0,1fr)] lg:px-2.5 lg:pt-23">
        <div className="order-2 lg:order-1">
          <div className="site-box grid gap-8 px-7 pt-14 pb-10 sm:px-12.5">
            <TileHead
              icon={faEnvelopeOpen}
              title="Ask Us ..."
              note="Have a question?"
            />
            <p className="site-text">
              Write it here and send it from your own WhatsApp or email, so the
              answer comes straight back to you.
            </p>
            <ContactComposer
              email={email}
              narrow
              whatsapp={whatsapp.slice(1)}
            />
          </div>
        </div>
        <div className="order-1 lg:order-2">
          <h2 className="site-title">
            Do you have <span className="site-accent">Any Questions?</span>
            <span className="block">Ask us today ...</span>
          </h2>
          <p className="site-lead mt-5 mb-8">
            Here is what shop owners ask us first. If your question is not here,
            send it to us.
          </p>
          <TileHead
            icon={faCircleQuestion}
            title="F.A.Qs"
            note="Frequently asked questions"
          />
          <div className="mt-10">
            <Faq offers={offers} />
          </div>
        </div>
      </section>
    </>
  );
}

/** The ways to reach Omari, a message started for the visitor, and a map. */
export function ContactPage({
  contact: { address, email, hours, mapPoint, phone, whatsapp },
}: {
  contact: SiteContact;
}) {
  const [latitude = 0, longitude = 0] = mapPoint.split(",").map(Number);
  const box = [
    longitude - 0.045,
    latitude - 0.05,
    longitude + 0.045,
    latitude + 0.05,
  ]
    .map((edge) => edge.toFixed(4))
    .join("%2C");
  const ways = [
    {
      detail: email,
      href: `mailto:${email}`,
      icon: faEnvelope,
      title: "Support",
    },
    {
      detail: phone,
      href: `tel:${phone.replaceAll(" ", "")}`,
      icon: faPhoneVolume,
      title: "Phone",
    },
    { detail: address, href: null, icon: faLocationDot, title: "Address" },
  ];
  return (
    <>
      <Cover path="/contact" title="Contact" />
      <section className="site-wrap pt-15 lg:pt-25">
        <ul className="grid gap-22 text-center lg:grid-cols-3 lg:gap-5">
          {ways.map(({ detail, href, icon, title }) => (
            <li key={title} className="site-reach grid justify-items-center">
              <span className="site-tile site-tile-solid size-20 rounded-[10px_10px_40px_10px] text-[1.875rem]">
                <Fa icon={icon} />
              </span>
              <h2 className="site-heading mt-4.5 lg:mt-5">{title}</h2>
              {href ? (
                <a
                  href={href}
                  className="text-[#5f5b53] transition [overflow-wrap:anywhere] hover:text-[var(--site-gold-small)]"
                >
                  {detail}
                </a>
              ) : (
                <p className="text-[#5f5b53]">{detail}</p>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-8 text-center text-[#5f5b53]">{hours}</p>
        <div className="relative mt-18 lg:mt-19 lg:min-h-179">
          <div className="rounded-[20px_20px_60px_20px] bg-[rgb(240_163_10/0.14)] px-5 py-8 shadow-[0_13px_30px_rgb(26_26_26/0.06)] sm:px-10 lg:w-[64.7%] lg:pt-17.5 lg:pr-30 lg:pb-12 lg:pl-15">
            <h2 className="site-title mb-10 lg:mb-9 lg:!text-[2.875rem]">
              <span className="site-accent">Get in touch</span> with us
            </h2>
            <ContactComposer email={email} whatsapp={whatsapp.slice(1)} />
          </div>
          <div className="relative mt-10 h-100 overflow-hidden rounded-[20px_20px_60px_20px] bg-[#e4e3df] shadow-[1px_11px_33px_rgb(26_26_26/0.1)] lg:absolute lg:top-16 lg:right-2.5 lg:mt-0 lg:h-150 lg:w-[39.7%]">
            <iframe
              title={`Map of ${address}`}
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik`}
              loading="lazy"
              className="size-full border-0 opacity-80 grayscale"
            />
            <p className="pointer-events-none absolute top-1/2 left-1/2 grid -translate-x-1/2 -translate-y-1/2 justify-items-center gap-2.5">
              <span className="bg-white px-5 py-2.5 whitespace-nowrap shadow-[0_3px_10px_rgb(0_0_0/0.25)]">
                Omari, {address}
              </span>
              <Fa icon={faLocationDot} className="site-accent text-[3.75rem]" />
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

/** Every page of the site in one list, for whoever cannot find one. */
export function SiteMapPage() {
  return (
    <>
      <Cover path="/site-map" title="Site map" />
      <section className="site-wrap pt-16 lg:px-2.5 lg:pt-25">
        <ul className="grid gap-5 md:grid-cols-2">
          {Object.entries(PAGES)
            .filter(([path]) => path !== "/site-map")
            .map(([path, { card, description, title }]) => (
              <li key={path} className="grid">
                <Link href={path} className="site-service !p-8 max-sm:!p-6">
                  <span className="font-display text-xl leading-[1.4] font-bold">
                    {path === "/" ? "Home" : title}
                  </span>
                  <span className="mt-1 text-[#55514a]">
                    {path === "/" ? card : description}
                  </span>
                </Link>
              </li>
            ))}
        </ul>
      </section>
    </>
  );
}
