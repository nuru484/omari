import type { ReactNode } from "react";

import {
  ArrowRight,
  ChevronRight,
  Clock,
  Link2,
  type LucideIcon,
  Mail,
  MapPin,
  Menu,
  Phone,
  Store,
  Wallet,
  WifiOff,
} from "lucide-react";
import Link from "next/link";

import { site } from "@/lib/site";

import { SiteNav } from "./site-nav";

/** The name, set as a mark: the dot is the coin that changes hands. */
export function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Omari, home"
      className={`inline-flex items-center gap-2.5 font-display text-[1.75rem] font-extrabold tracking-[-0.04em] ${onDark ? "text-white" : "text-[var(--site-ink)]"}`}
    >
      <span
        aria-hidden
        className={`relative grid size-10 place-items-center rounded-[0.5rem_0.5rem_1.1rem_0.5rem] text-[1.1rem] ${onDark ? "bg-white text-[var(--site-ink)]" : "bg-[var(--site-ink)] text-white"}`}
      >
        O
        <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[var(--site-accent)]" />
      </span>
      Omari
    </Link>
  );
}

/** A fact with its picture, as the top of the page gives them. */
export function InfoTile({
  icon: Icon,
  label,
  value,
  white = false,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  white?: boolean;
}) {
  return (
    <div className="flex items-center gap-4">
      <span className={`site-tile ${white ? "site-tile-white" : ""}`}>
        <Icon aria-hidden className="size-6" strokeWidth={1.75} />
      </span>
      <p className="grid gap-0.5">
        <span className="site-accent text-[0.8125rem] font-extrabold tracking-[0.04em] uppercase">
          {label}
        </span>
        <span className="font-display text-[1.0625rem] leading-tight font-bold">
          {value}
        </span>
      </p>
    </div>
  );
}

/** The mark above a section's heading. */
export function Mark({ className = "" }: { className?: string }) {
  return (
    <Store
      aria-hidden
      className={`site-accent size-12 ${className}`}
      strokeWidth={1.4}
    />
  );
}

function Header() {
  return (
    <>
      <header className="sticky top-0 z-40 bg-[var(--site-bg)]/90 backdrop-blur-md lg:static lg:bg-transparent lg:backdrop-blur-none">
        <div className="site-wrap flex items-center justify-between gap-4 py-3 lg:pt-9 lg:pb-7">
          <Wordmark />
          <div className="hidden items-center gap-10 lg:flex">
            <InfoTile
              icon={WifiOff}
              label="Works offline"
              value="Sell with no internet"
            />
            <InfoTile
              icon={Wallet}
              label="Mobile money"
              value="MTN, Telecel and AT"
            />
          </div>
          <div className="flex items-center gap-2 lg:hidden">
            <Link
              href={site.start}
              className="site-btn site-btn-accent !min-h-11 !px-4"
            >
              Start free
            </Link>
            {/* No script: the menu opens and closes as a disclosure does. */}
            <details className="group relative">
              <summary
                aria-label="Menu"
                className="grid size-11 cursor-pointer list-none place-items-center rounded-[var(--site-leaf-small)] bg-white [&::-webkit-details-marker]:hidden"
              >
                <Menu aria-hidden className="size-5" />
              </summary>
              <nav
                aria-label="Site"
                className="page-enter site-shadow absolute top-13 right-0 grid w-60 gap-1 rounded-[var(--site-leaf)] bg-white p-3"
              >
                <SiteNav />
                <Link href={site.signIn} className="site-navlink">
                  Sign in
                </Link>
              </nav>
            </details>
          </div>
        </div>
      </header>
      {/* The way around, in a box of its own that follows the reader down. */}
      <div className="sticky top-3 z-40 hidden lg:block">
        <div className="site-wrap">
          <div className="flex items-stretch justify-between rounded-[0.875rem_0.875rem_2.75rem_0.875rem] bg-white shadow-[0_18px_40px_-28px_rgb(17_23_66/0.45)]">
            <nav
              aria-label="Site"
              className="flex items-center gap-1.5 py-5 pl-6"
            >
              <SiteNav />
            </nav>
            <div className="flex items-stretch">
              <Link
                href={site.signIn}
                className="site-navlink mr-3 flex items-center self-center"
              >
                Sign in
              </Link>
              <Link href={site.start} className="site-navcta">
                Start free
              </Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const USEFUL = [
  { href: "/features", label: "Everything Omari does" },
  { href: "/pricing", label: "Plans and prices" },
  { href: site.signIn, label: "Sign in to your shop" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy notice" },
];

function Footer() {
  const { address, email, hours, phone, placeholder } = site.contact;
  const reach = [
    { icon: Phone, label: "Phone", value: phone },
    { icon: Mail, label: "Email", value: email },
    { icon: Clock, label: "Hours", value: hours },
    { icon: MapPin, label: "Office", value: address },
  ];
  return (
    <footer className="mt-auto pt-20">
      <div className="site-soft rounded-tl-[3rem] lg:rounded-tl-[6rem]">
        <div className="site-wrap grid gap-8 pb-12 lg:grid-cols-[1fr_1fr_1.1fr] lg:gap-12 lg:pb-14">
          <div className="site-ink -mt-12 grid content-start gap-6 rounded-[var(--site-leaf)] p-8 lg:p-10">
            <Wordmark onDark />
            <p className="leading-[1.9] text-white/75">
              Sales, stock and mobile money for shops in Ghana. On your phone,
              with or without internet. Omari will never ask for your mobile
              money PIN.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href={site.start} className="site-btn site-btn-accent">
                Start free
              </Link>
              <Link href="/contact" className="site-btn site-btn-ghost">
                Talk to us
              </Link>
            </div>
          </div>
          <nav aria-label="Useful links" className="pt-8 lg:pt-12">
            <h2 className="site-bar">Useful links</h2>
            <ul className="mt-6 grid gap-3 px-2">
              {USEFUL.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="group flex items-center gap-3 font-medium"
                  >
                    <span className="grid size-8 place-items-center rounded-[0.4rem_0.4rem_0.8rem_0.4rem] bg-[var(--site-accent)]">
                      <Link2 aria-hidden className="size-4" />
                    </span>
                    <span className="underline-offset-4 group-hover:underline">
                      {link.label}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="pt-2 lg:pt-12">
            <h2 className="site-bar">
              Talk to us
              {placeholder ? (
                <span className="ml-2 rounded-full bg-white/15 px-2 py-0.5 text-[0.625rem] tracking-normal normal-case">
                  placeholders
                </span>
              ) : null}
            </h2>
            <dl className="mt-4 grid px-2">
              {reach.map(({ icon: Icon, label, value }) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-4 border-b border-[var(--site-ink)]/10 py-3.5"
                >
                  <dt className="flex items-center gap-2.5 font-medium">
                    <Icon aria-hidden className="site-accent size-4.5" />
                    {label}
                  </dt>
                  <dd className="text-right font-semibold [overflow-wrap:anywhere]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
      <p className="site-wrap py-7 text-sm text-[var(--site-ink)]/70">
        © {new Date().getFullYear()} Omari. Made for shops in Ghana.
      </p>
    </footer>
  );
}

/** The frame of every public page: the way around above, the rest below. */
export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <div className="site flex min-h-dvh flex-col">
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
    </div>
  );
}

/** The main ask: an arrow on its own tile, then the words. */
export function ArrowLink({
  children,
  href = site.start,
}: {
  children: ReactNode;
  href?: string;
}) {
  return (
    <Link href={href} className="site-arrowbtn">
      <span>
        <ArrowRight aria-hidden className="size-5" />
      </span>
      <span>{children}</span>
    </Link>
  );
}

/** The two ways on from any section: start, or read more. */
export function StartActions({
  more,
  onDark = false,
}: {
  more?: { href: string; label: string };
  onDark?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link href={site.start} className="site-btn site-btn-accent">
        Start free
        <ChevronRight aria-hidden className="size-4" strokeWidth={3} />
      </Link>
      {more ? (
        <Link
          href={more.href}
          className={`site-btn ${onDark ? "site-btn-ghost" : "site-btn-line"}`}
        >
          {more.label}
        </Link>
      ) : null}
    </div>
  );
}

/**
 * A section's heading, centred: the mark, what the section is about, then
 * the claim, its last words in the warm colour.
 */
export function SectionHead({
  accent,
  children,
  kicker,
  title,
}: {
  accent?: string;
  children?: ReactNode;
  kicker: string;
  title: string;
}) {
  return (
    <div className="site-reveal mx-auto grid max-w-2xl justify-items-center gap-4 text-center">
      <Mark />
      <p className="site-kicker">{kicker}</p>
      <h2 className="site-title">
        {title}
        {accent ? (
          <>
            {" "}
            <span className="site-accent block">{accent}</span>
          </>
        ) : null}
      </h2>
      {children ? <p className="site-lead">{children}</p> : null}
    </div>
  );
}
