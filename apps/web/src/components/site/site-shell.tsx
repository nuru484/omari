import type { ReactNode } from "react";

import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import {
  faArrowRight,
  faBars,
  faChevronRight,
  faClock,
  faEnvelope,
  faHouse,
  faLink,
  faLocationDot,
  faStore,
  faWifi,
  faPhone,
  type IconDefinition,
} from "@fortawesome/free-solid-svg-icons";
import Image from "next/image";
import Link from "next/link";

import { BrandLogo } from "@/components/brand-mark";
import { site, type SitePath } from "@/lib/site";

import { Fa, Mark } from "./icons";
import { TrailJsonLd } from "./json-ld";
import { CUTOUTS, PHOTOS } from "./photos";
import { SiteMotion } from "./site-motion";
import { SiteNav } from "./site-nav";

/** The logo, as the way home. */
export function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Omari, home"
      className={`inline-block ${onDark ? "text-white" : ""}`}
    >
      <BrandLogo className="h-9.5 w-auto lg:h-12" />
    </Link>
  );
}

/** A fact with its picture, as the top of the page gives them. */
function InfoTile({
  icon,
  label,
  value,
}: {
  icon: IconDefinition;
  label: string;
  value: string;
}) {
  return (
    <div className="site-info flex items-center gap-5">
      <span className="site-tile site-tile-soft">
        <Fa icon={icon} />
      </span>
      <p className="grid gap-1.5 leading-none">
        <span className="site-accent-small text-[0.9375rem] font-semibold uppercase">
          {label}
        </span>
        <span className="text-lg leading-none font-bold">{value}</span>
      </p>
    </div>
  );
}

const { email, hours, phone, whatsapp } = site.contact;

const CHANNELS = [
  {
    color: "#128c4b",
    href: `https://wa.me/${whatsapp}`,
    icon: faWhatsapp,
    label: "WhatsApp",
  },
  {
    color: "#1a1a1a",
    href: `tel:${phone.replaceAll(" ", "")}`,
    icon: faPhone,
    label: "Call us",
  },
  {
    color: "#1a1a1a",
    href: `mailto:${email}`,
    icon: faEnvelope,
    label: "Email",
  },
];

/** The ways to reach Omari, each a small tile that takes its own colour. */
function Channels({ solid = false }: { solid?: boolean }) {
  return (
    <ul className={`flex ${solid ? "gap-2.5" : "gap-1.5"}`}>
      {CHANNELS.map(({ color, href, icon, label }) => (
        <li key={label}>
          <a
            href={href}
            aria-label={label}
            className={`site-social ${solid ? "site-social-solid" : ""}`}
            style={
              {
                "--site-social":
                  solid && label !== "WhatsApp" ? "#fff3" : color,
              } as React.CSSProperties
            }
          >
            <Fa icon={icon} />
          </a>
        </li>
      ))}
    </ul>
  );
}

function Header() {
  return (
    <>
      <header className="site-anchor-top sticky top-0 z-40 bg-white shadow-[0_10px_30px_rgb(26_26_26/0.08)] lg:static lg:bg-transparent lg:shadow-none">
        <div className="site-wrap flex items-center justify-between gap-4 py-6 lg:pt-10 lg:pb-10">
          <Wordmark />
          <div className="hidden items-center gap-12 lg:flex">
            <InfoTile
              icon={faStore}
              label="Made for"
              value="Shops across Ghana"
            />
            <InfoTile
              icon={faWifi}
              label="No internet?"
              value="Keep on selling"
            />
          </div>
          {/* No script: the menu opens and closes as a disclosure does. */}
          <details className="relative lg:hidden">
            <summary
              aria-label="Menu"
              className="site-tile site-tile-solid size-13 cursor-pointer list-none text-xl [&::-webkit-details-marker]:hidden"
            >
              <Fa icon={faBars} />
            </summary>
            <nav
              aria-label="Site"
              className="page-enter absolute top-16 right-0 grid w-64 gap-1 rounded-[10px_10px_40px_10px] bg-white p-5 shadow-[0_20px_50px_rgb(26_26_26/0.25)]"
            >
              <SiteNav />
              <Link href={site.start} className="site-btn site-btn-sm mt-3">
                Start free
              </Link>
            </nav>
          </details>
        </div>
      </header>
      {/* The way around, half over whatever begins the page. */}
      <div className="site-anchor sticky top-3 z-40 -mb-11 hidden lg:block">
        <div className="site-wrap relative">
          <div className="flex h-22.5 items-stretch rounded-[6px_6px_20px_6px] bg-white shadow-[0_10px_30px_rgb(26_26_26/0.1)] xl:-mr-3">
            <nav aria-label="Site" className="flex items-center gap-0.5 pl-6">
              <SiteNav />
            </nav>
            <div className="mr-8 ml-auto hidden items-center xl:flex">
              <Channels />
            </div>
            <Link href={site.start} className="site-navcta max-xl:ml-auto">
              Start free
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

const USEFUL = [
  { href: "/about", label: "About Omari" },
  { href: "/faq", label: "Questions" },
  { href: "/pricing", label: "Plans and prices" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy notice" },
  { href: "/site-map", label: "Site map" },
];

const REACH = [
  { icon: faPhone, label: "Phone", value: phone },
  { icon: faEnvelope, label: "Email", value: email },
  { icon: faClock, label: "Hours", value: hours },
  { icon: faLocationDot, label: "Where", value: "All over Ghana" },
];

function Footer() {
  return (
    <footer className="mt-28 lg:mt-32">
      <div className="rounded-[20px_20px_50px_20px] bg-[var(--site-soft)]">
        <div className="site-wrap grid gap-8 pb-12 md:grid-cols-2 lg:grid-cols-3 lg:gap-13 lg:pb-0">
          <div className="site-dark site-accents -mt-12.5 grid content-start gap-7 rounded-[10px_10px_40px_10px] bg-[var(--site-ink)] p-8 sm:p-12.5 lg:-mb-1.5">
            <Wordmark onDark />
            <p className="leading-8 text-[#b3afa6]">
              Sales, stock and mobile money for shops in Ghana, on the phone you
              already have, with or without internet. Omari will never ask for
              your mobile money PIN.
            </p>
            <Channels solid />
          </div>
          <nav
            aria-label="Useful links"
            className="site-foot md:mt-12.5 lg:mb-12.5"
          >
            <h2 className="site-bar">Useful links</h2>
            <ul className="mt-8 grid gap-2.5 px-3 sm:px-7.5">
              {USEFUL.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="site-footlink">
                    <span>
                      <Fa icon={faLink} />
                    </span>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="site-foot md:max-lg:col-span-2 lg:mt-12.5 lg:mb-12.5">
            <h2 className="site-bar">Talk to us</h2>
            <dl className="mt-7 px-3 sm:px-7.5">
              {REACH.map(({ icon, label, value }) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-4 border-b border-[#1a1a1a1a] py-2.5"
                >
                  <dt className="flex items-center gap-2">
                    <Fa icon={icon} className="site-accent" />
                    {label}
                  </dt>
                  <dd className="text-right [overflow-wrap:anywhere]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {site.contact.placeholder ? (
              <p className="mt-4 px-3 text-sm opacity-70 sm:px-7.5">
                Placeholder details until launch.
              </p>
            ) : null}
          </div>
        </div>
      </div>
      <div className="site-wrap flex items-end justify-between gap-6 lg:px-8">
        <p className="py-10 text-sm text-[rgb(26_26_26/0.7)] lg:pb-12">
          Copyright © {new Date().getFullYear()} Omari. Made for shops in Ghana.
        </p>
        <div aria-hidden className="hidden items-end gap-6 pt-7 md:flex">
          {[CUTOUTS.clothes, CUTOUTS.street, CUTOUTS.shop, CUTOUTS.market].map(
            (cut) => (
              <span
                key={cut.alt}
                className="relative block h-31 w-26 overflow-hidden"
              >
                <Image
                  src={cut.src}
                  alt=""
                  sizes="8rem"
                  className="absolute top-0 left-1/2 h-auto w-26 max-w-none -translate-x-1/2"
                />
              </span>
            ),
          )}
        </div>
      </div>
    </footer>
  );
}

/** The frame of every public page: the way around above, the rest below. */
export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <div className="site flex min-h-dvh flex-col overflow-x-clip">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-[var(--site-ink)] focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to the page
      </a>
      <Header />
      <main id="main" className="flex-1">
        {children}
      </main>
      <Footer />
      <SiteMotion />
    </div>
  );
}

/** The band that opens every page but the home page, and where it sits. */
export function Cover({ path, title }: { path?: SitePath; title: string }) {
  return (
    <div className="site-cover site-dark grid min-h-47 content-center justify-items-center gap-4 px-5 py-10 text-center lg:min-h-86 lg:pt-19">
      <Image src={PHOTOS.tomatoes.src} alt="" fill priority sizes="100vw" />
      <h1 className="font-display text-[1.75rem] leading-normal font-bold lg:text-5xl lg:leading-normal">
        {title}
      </h1>
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-3 text-sm font-bold text-[var(--site-soft)]"
      >
        <Link
          href="/"
          aria-label="Home"
          className="transition hover:text-white"
        >
          <Fa icon={faHouse} />
        </Link>
        <Fa icon={faChevronRight} className="text-xs opacity-70" />
        <span aria-current="page">{title}</span>
      </nav>
      {path ? <TrailJsonLd path={path} /> : null}
    </div>
  );
}

/** The hero's ask: an arrow on its own tile, then the words. */
export function ArrowLink({ children }: { children: ReactNode }) {
  return (
    <Link href={site.start} className="site-arrowbtn">
      <span>
        <Fa icon={faArrowRight} />
      </span>
      <span>{children}</span>
    </Link>
  );
}

/** The ask everywhere else: the words, then a chevron. */
export function NextLink({
  children,
  href = site.start,
}: {
  children: ReactNode;
  href?: string;
}) {
  return (
    <Link href={href} className="site-btn site-btn-lg">
      {children}
      <Fa icon={faChevronRight} className="text-[0.8125rem]" />
    </Link>
  );
}

/**
 * A section's heading, centred: the mark, what the section is about, then
 * the claim, its last words in orange.
 */
export function SectionHead({
  accent,
  children,
  kicker,
  stacked = false,
  title,
}: {
  accent: string;
  children?: ReactNode;
  kicker: string;
  /** The orange words on a line of their own. */
  stacked?: boolean;
  title: string;
}) {
  return (
    <div className="mx-auto grid max-w-3xl justify-items-center text-center">
      <Mark />
      <p className="site-kicker mt-4">{kicker}</p>
      <h2 className="site-title mt-4">
        {title}{" "}
        <span className={`site-accent ${stacked ? "block" : ""}`}>
          {accent}
        </span>
      </h2>
      {children ? <p className="site-lead mt-4 max-w-2xl">{children}</p> : null}
    </div>
  );
}

/** One last ask, across the page in orange. */
export function FinalCta() {
  return (
    <section className="site-wrap">
      <div className="grid justify-items-center gap-5 rounded-[10px_10px_60px_10px] bg-[var(--site-accent)] px-6 py-16 text-center lg:py-20">
        <p className="tracking-[0.25em] uppercase sm:tracking-[0.375em]">
          Sign up and sell today
        </p>
        <h2 className="site-title lg:!text-5xl lg:!leading-[1.4]">
          Open your shop on{" "}
          <span className="border-b-2 border-[var(--site-ink)]/45">Omari</span>{" "}
          today
        </h2>
        <Link href={site.start} className="site-btn site-btn-ink">
          Start free
        </Link>
      </div>
    </section>
  );
}
