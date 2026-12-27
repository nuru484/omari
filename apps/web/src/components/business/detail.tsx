import { ArrowLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/*
 * What every page about one thing is built from, as on the phone: who or
 * what it is with what can be done to it, its figures side by side, its
 * facts as named lines, and its parts each on a surface of its own.
 */

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .map((word) => word.charAt(0).toUpperCase())
    .filter((_, at, all) => at === 0 || at === all.length - 1)
    .join("");

/** The way back to the list a page came from. */
export function BackTo({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="type-body -ml-2 flex min-h-9 w-fit items-center gap-2 rounded-control px-2 font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring print:hidden"
    >
      <ArrowLeft aria-hidden className="size-5" />
      Back
    </Link>
  );
}

/**
 * The page of one thing. On the left a slip that stays in sight: what it is,
 * large, where it stands, what can be done to it, and its facts under a
 * dashed line. On the right its parts, each on a card. A phone has them one
 * under another.
 */
export function RecordPage({
  actions,
  badge,
  children,
  facts = [],
  icon: Icon,
  note,
  picture,
  subtitle,
  title,
}: {
  /** Its buttons, the main one first. */
  actions?: ReactNode;
  badge?: ReactNode;
  /** The parts. */
  children: ReactNode;
  facts?: readonly Fact[];
  /** A mark for a thing; a person's initials stand for them without one. */
  icon?: LucideIcon;
  /** A line in small print at the foot of the slip. */
  note?: ReactNode;
  picture?: ReactNode;
  subtitle?: ReactNode;
  title: string;
}) {
  return (
    <div className="grid items-start gap-4 @[56rem]/main:grid-cols-[21rem_minmax(0,1fr)]">
      <div className="panel grid min-w-0 gap-5 @[56rem]/main:sticky @[56rem]/main:top-21">
        <div className="grid justify-items-center gap-3 pt-2 text-center">
          {picture ?? (
            <span
              aria-hidden
              className="grid size-16 flex-none place-items-center rounded-full bg-muted text-xl font-medium text-foreground"
            >
              {Icon ? (
                <Icon className="size-7" strokeWidth={1.7} />
              ) : (
                initials(title) || "#"
              )}
            </span>
          )}
          <div className="grid min-w-0 justify-items-center gap-1.5">
            <h1 className="type-page-title [overflow-wrap:anywhere]">
              {title}
            </h1>
            {subtitle ? (
              <div className="type-body text-muted-foreground [overflow-wrap:anywhere]">
                {subtitle}
              </div>
            ) : null}
            {badge ? (
              <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                {badge}
              </div>
            ) : null}
          </div>
        </div>
        {actions ? (
          <div className="grid gap-2 empty:hidden print:hidden">{actions}</div>
        ) : null}
        {facts.some(([, value]) => Boolean(value)) ? (
          <div className="border-t border-dashed border-border-strong pt-2">
            <FactList rows={facts} />
          </div>
        ) : null}
        {note ? <div className="type-help empty:hidden">{note}</div> : null}
      </div>
      <div className="grid min-w-0 gap-4">{children}</div>
    </div>
  );
}

/** Two to four figures side by side. */
export function FigureRow({
  items,
}: {
  items: readonly {
    label: string;
    tone?: "bad" | "good" | "plain" | "wait";
    value: string;
  }[];
}) {
  return (
    <dl className="figure-row grid-cols-2 max-sm:[&>:last-child:nth-child(odd)]:col-span-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      {items.map(({ label, tone = "plain", value }) => (
        <div key={label} className="grid content-start gap-0.5">
          <dt className="type-help">{label}</dt>
          <dd
            className={cn(
              "text-xl font-semibold tabular-nums [overflow-wrap:anywhere]",
              tone === "bad" && "text-destructive",
              tone === "good" && "text-success",
              tone === "wait" && "text-warning",
            )}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A part of the page under its heading, with what can be done to it beside it. */
export function Part({
  actions,
  children,
  className,
  title,
}: {
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  title: string;
}) {
  return (
    <section className={cn("panel grid content-start gap-4", className)}>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <h2 className="type-section-title">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export type Fact = readonly [label: string, value: ReactNode];

/**
 * Named facts, each on a line; one with nothing to say is left out. A short
 * value stands at the end of its line. One that does not fit goes under its
 * name, from the left, over as many lines as it needs.
 */
export function FactList({ rows }: { rows: readonly Fact[] }) {
  return (
    <dl className="grid">
      {rows
        .filter(([, value]) => Boolean(value))
        .map(([label, value]) => (
          <div
            key={label}
            className="flex flex-wrap items-baseline gap-x-6 gap-y-0.5 py-2.5"
          >
            <dt className="type-help grow">{label}</dt>
            <dd className="type-body min-w-0 font-medium [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
    </dl>
  );
}
