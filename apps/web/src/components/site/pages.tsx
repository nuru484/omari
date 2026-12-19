import type { SiteOffers } from "@omari/core";

import { Check, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import Image from "next/image";

import { site } from "@/lib/site";

import { ContactComposer } from "./contact-composer";
import { Faq } from "./faq";
import { FEATURES } from "./features-data";
import { FinalCta } from "./home";
import { PHOTOS } from "./photos";
import { cheapest, Plans } from "./plans";
import { Mark, SectionHead, StartActions } from "./site-shell";

const arrive = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** The top of a page that is not the home page. */
function PageHead({
  accent,
  children,
  kicker,
  title,
}: {
  accent?: string;
  children: string;
  kicker: string;
  title: string;
}) {
  return (
    <section className="pt-6 lg:pt-10">
      <div className="site-soft rounded-br-[3rem] lg:ml-[max(2rem,calc(50%-36rem))] lg:rounded-tl-[0.875rem] lg:rounded-br-[8rem]">
        <div className="site-wrap grid justify-items-start gap-5 py-14 lg:mx-0 lg:max-w-4xl lg:px-16 lg:py-24">
          <Mark className="site-arrive" />
          <p className="site-kicker site-arrive">{kicker}</p>
          <h1 className="site-display site-arrive" style={arrive(1)}>
            {title}
            {accent ? <span className="site-accent"> {accent}</span> : null}
          </h1>
          <p className="site-lead site-arrive max-w-2xl" style={arrive(2)}>
            {children}
          </p>
        </div>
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
        title="Everything a shop needs,"
        accent="and nothing it does not."
      >
        Omari replaces the exercise book, the calculator and the guesswork. Here
        is all of it.
      </PageHead>
      <section className="site-wrap grid gap-6 py-16 md:grid-cols-2 lg:py-28">
        {FEATURES.map(({ icon: Icon, lead, points, title }, index) => (
          <article
            key={title}
            className={`site-card site-lift site-reveal grid content-start gap-5 !p-9 ${index % 4 === 1 || index % 4 === 2 ? "site-card-soft" : ""}`}
          >
            <div className="flex items-center gap-4">
              <span
                className={`site-icon ${index % 4 === 1 || index % 4 === 2 ? "" : "site-icon-soft"}`}
              >
                <Icon aria-hidden className="size-8" strokeWidth={1.4} />
              </span>
              <h2 className="font-display text-[1.75rem] leading-tight font-extrabold tracking-tight">
                {title}
              </h2>
            </div>
            <p className="font-display text-lg font-bold">{lead}</p>
            <ul className="grid gap-3">
              {points.map((point) => (
                <li key={point} className="flex gap-3 leading-relaxed">
                  <Check
                    aria-hidden
                    className="site-accent mt-1 size-5 shrink-0"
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
  const from = offers ? cheapest(offers) : null;
  return (
    <>
      <PageHead
        kicker="Pricing"
        title={
          offers ? `Free for ${String(offers.trialDays)} days.` : "Start free."
        }
        accent={from ? `Then from ${from} a month.` : "No paperwork to start."}
      >
        Try everything with your own products and your own customers. You pay
        nothing until the trial ends, and then you pay by mobile money.
      </PageHead>
      <section className="site-wrap grid gap-20 py-16 lg:py-28">
        {offers && offers.plans.length > 0 ? (
          <Plans offers={offers} />
        ) : (
          <div className="site-card mx-auto grid max-w-xl justify-items-center gap-5 !p-10 text-center">
            <h2 className="font-display text-3xl font-extrabold">
              Prices are on their way
            </h2>
            <p className="site-lead !text-base">
              We could not load the plans just now. Start free today, or ask us
              and we will tell you what each plan costs.
            </p>
            <StartActions more={{ href: "/contact", label: "Ask us" }} />
          </div>
        )}
        <div className="site-reveal grid items-center gap-10 lg:grid-cols-[1fr_1.3fr]">
          <div className="site-photo mx-auto aspect-[4/5] w-full max-w-sm">
            <Image
              src={PHOTOS.shop.src}
              alt={PHOTOS.shop.alt}
              fill
              sizes="(min-width: 1024px) 24rem, 90vw"
              className="object-cover"
            />
          </div>
          <div className="site-soft grid gap-7 rounded-[var(--site-leaf)] p-8 sm:p-12">
            <h2 className="site-title">
              Every plan <span className="site-accent">includes</span>
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2">
              {INCLUDED.map((line) => (
                <li key={line} className="flex gap-3 font-medium">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[var(--site-accent)]">
                    <Check aria-hidden className="size-3.5" strokeWidth={3.5} />
                  </span>
                  {line}
                </li>
              ))}
            </ul>
            <p className="leading-relaxed opacity-75">
              Plans differ only in how many branches, staff and phones your
              business may have, and you can move between them as you grow.
            </p>
          </div>
        </div>
      </section>
      <section className="site-wrap grid gap-12 pb-10">
        <SectionHead
          kicker="Questions"
          title="Before you"
          accent="start selling"
        />
        <Faq offers={offers} />
      </section>
      <FinalCta />
    </>
  );
}

/** Marks a detail that stands in for the real one (lib/site.ts). */
function Standin() {
  return site.contact.placeholder ? (
    <span className="ml-2 rounded-full bg-warning-tint px-2 py-0.5 align-middle font-sans text-[0.6875rem] font-semibold tracking-normal text-warning">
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
      <PageHead
        kicker="Contact"
        title="Talk to a person,"
        accent="not a robot."
      >
        A question before you start, help setting up your shop, or a problem at
        the counter: we are here for it.
      </PageHead>
      <section className="site-wrap grid gap-8 py-16 lg:grid-cols-[1fr_1.15fr] lg:gap-12 lg:py-28">
        <ul className="grid content-start gap-5 sm:grid-cols-2 lg:grid-cols-1">
          {ways.map(({ detail, href, icon: Icon, note, title }, index) => (
            <li
              key={title}
              className={`site-card site-lift site-reveal flex items-center gap-5 ${index % 2 === 1 ? "site-card-soft" : ""}`}
            >
              <span
                className={`site-icon ${index % 2 === 1 ? "" : "site-icon-soft"}`}
              >
                <Icon aria-hidden className="size-7" strokeWidth={1.5} />
              </span>
              <div className="grid min-w-0 gap-0.5">
                <h2 className="font-display text-xl font-extrabold">
                  {title}
                  <Standin />
                </h2>
                {href ? (
                  <a
                    href={href}
                    className="site-accent font-bold underline-offset-4 [overflow-wrap:anywhere] hover:underline"
                  >
                    {detail}
                  </a>
                ) : (
                  <p className="font-bold">{detail}</p>
                )}
                <p className="text-sm opacity-70">{note}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="site-card site-shadow site-reveal grid content-start gap-6 !p-8 sm:!p-12">
          <div className="grid gap-2">
            <h2 className="font-display text-3xl font-extrabold tracking-tight">
              Send us <span className="site-accent">a message</span>
            </h2>
            <p className="leading-relaxed opacity-75">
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
