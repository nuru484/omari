import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/*
 * What every page about one thing is built from, as on the phone: who or
 * what it is with what can be done to it, its figures side by side, its
 * facts as named lines, and its parts each on a surface of its own.
 */

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .map((word) => word.charAt(0).toUpperCase())
    .filter((_, at, all) => at === 0 || at === all.length - 1)
    .join("");

export function BackTo({ children, href }: { children: string; href: string }) {
  return (
    <Link
      href={href}
      className="type-help w-fit underline-offset-4 hover:underline print:hidden"
    >
      {children}
    </Link>
  );
}

/** The top of the page. `children` are its buttons. */
export function RecordHead({
  badge,
  children,
  icon: Icon,
  picture,
  subtitle,
  title,
}: {
  badge?: ReactNode;
  children?: ReactNode;
  /** A mark for a thing; a person's initials stand for them without one. */
  icon?: LucideIcon;
  picture?: ReactNode;
  subtitle?: ReactNode;
  title: string;
}) {
  return (
    <div className="panel flex flex-wrap items-center gap-x-5 gap-y-4">
      {picture ?? (
        <span
          aria-hidden
          className="grid size-16 flex-none place-items-center rounded-full bg-primary-tint text-xl font-bold text-primary-strong"
        >
          {Icon ? <Icon className="size-7" /> : initials(title) || "#"}
        </span>
      )}
      <div className="grid min-w-0 flex-1 basis-60 gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="type-page-title [overflow-wrap:anywhere]">{title}</h1>
          {badge}
        </div>
        {subtitle ? (
          <div className="type-body text-muted-foreground [overflow-wrap:anywhere]">
            {subtitle}
          </div>
        ) : null}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {children}
        </div>
      ) : null}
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
    <dl className="figure-row grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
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

/** Named facts, each on a line; one with nothing to say is left out. */
export function FactList({
  rows,
}: {
  rows: readonly (readonly [label: string, value: ReactNode])[];
}) {
  return (
    <dl className="grid">
      {rows
        .filter(([, value]) => Boolean(value))
        .map(([label, value]) => (
          <div
            key={label}
            className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 border-b py-2.5 last:border-b-0"
          >
            <dt className="type-help">{label}</dt>
            <dd className="type-body min-w-0 text-right font-medium [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
    </dl>
  );
}
