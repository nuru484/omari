import type { ReactNode } from "react";

import { ArrowRight, Menu } from "lucide-react";
import Link from "next/link";

import { site } from "@/lib/site";

import { SiteNav } from "./site-nav";

/** The name, set as a mark: the dot is the coin that changes hands. */
export function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Omari, home"
      className={`inline-flex items-center gap-2 font-display text-[1.375rem] font-bold tracking-[-0.03em] ${onDark ? "text-white" : "text-primary"}`}
    >
      <span
        aria-hidden
        className="relative grid size-8 place-items-center rounded-[0.7rem] bg-primary text-[0.95rem] text-white"
      >
        O
        <span className="absolute top-1 right-1 size-1.5 rounded-full bg-[var(--site-gold)]" />
      </span>
      Omari
    </Link>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-white/85 backdrop-blur-md">
      <div className="site-wrap flex h-16 items-center justify-between gap-4">
        <Wordmark />
        <nav aria-label="Site" className="hidden items-center gap-1 md:flex">
          <SiteNav />
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href={site.signIn}
            className="hidden rounded-full px-3.5 py-2 text-[0.9375rem] font-medium text-foreground/75 transition-surface hover:text-primary sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href={site.start}
            className="site-btn site-btn-primary !min-h-10 !px-4 !text-sm"
          >
            Start free
          </Link>
          {/* No script: the menu opens and closes as a disclosure does. */}
          <details className="group relative md:hidden">
            <summary
              aria-label="Menu"
              className="grid size-10 cursor-pointer list-none place-items-center rounded-full border border-border-strong/60 [&::-webkit-details-marker]:hidden"
            >
              <Menu aria-hidden className="size-5" />
            </summary>
            <nav
              aria-label="Site"
              className="page-enter absolute top-12 right-0 grid w-56 gap-1 rounded-2xl border bg-white p-2 shadow-[0_24px_48px_-24px_rgb(17_23_66/0.45)]"
            >
              <SiteNav className="rounded-xl" />
              <Link
                href={site.signIn}
                className="rounded-xl px-3.5 py-2 text-[0.9375rem] font-medium text-foreground/75"
              >
                Sign in
              </Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

const FOOTER: { links: { href: string; label: string }[]; title: string }[] = [
  {
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: site.start, label: "Start free" },
      { href: site.signIn, label: "Sign in" },
    ],
    title: "Product",
  },
  {
    links: [
      { href: "/contact", label: "Contact us" },
      { href: "/terms", label: "Terms" },
      { href: "/privacy", label: "Privacy notice" },
    ],
    title: "Company",
  },
];

function Footer() {
  return (
    <footer className="site-ink mt-auto">
      <div className="site-wrap grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <div className="grid content-start gap-4">
          <Wordmark onDark />
          <p className="max-w-xs text-sm leading-relaxed text-white/70">
            Sales, stock and mobile money for shops in Ghana. On your phone,
            with or without internet.
          </p>
        </div>
        {FOOTER.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="text-xs font-bold tracking-[0.08em] text-white/55 uppercase">
              {column.title}
            </h2>
            <ul className="mt-4 grid gap-2.5 text-sm">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-white/85 underline-offset-4 hover:text-white hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <div>
          <h2 className="text-xs font-bold tracking-[0.08em] text-white/55 uppercase">
            Talk to us
          </h2>
          <ul className="mt-4 grid gap-2.5 text-sm text-white/85">
            <li>{site.contact.phone}</li>
            <li className="[overflow-wrap:anywhere]">{site.contact.email}</li>
            <li>{site.contact.address}</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="site-wrap py-5 text-xs text-white/55">
          © {new Date().getFullYear()} Omari. Omari will never ask for your
          mobile money PIN.
        </p>
      </div>
    </footer>
  );
}

/** The frame of every public page: the way around above, the rest below. */
export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <div className="site flex min-h-dvh flex-col text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-white"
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
      <Link
        href={site.start}
        className={`site-btn ${onDark ? "site-btn-gold" : "site-btn-primary"}`}
      >
        Start free
        <ArrowRight aria-hidden className="size-4" />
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

/** A section's heading: what it is about, then the claim. */
export function SectionHead({
  children,
  kicker,
  title,
}: {
  children?: ReactNode;
  kicker: string;
  title: string;
}) {
  return (
    <div className="site-reveal mx-auto grid max-w-2xl gap-3 text-center">
      <p className="site-kicker">{kicker}</p>
      <h2 className="site-title">{title}</h2>
      {children ? (
        <p className="site-lead text-muted-foreground">{children}</p>
      ) : null}
    </div>
  );
}
