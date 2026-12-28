"use client";

import { type LucideIcon, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { axisTop, change, type Column, compactCedis } from "@/lib/chart";
import { cn } from "@/lib/utils";

/*
 * The charts reports are drawn with. Each says nothing its table does not:
 * the table under a chart is where every figure can be read exactly. Three
 * colours tell series apart, always in the same order (globals.css); a
 * state (went through, did not) wears the colours of a state and its word.
 */

export type Tone = "bad" | "good" | "quiet" | "s1" | "s2" | "s3";
const TONE: Record<Tone, string> = {
  bad: "bg-destructive",
  good: "bg-success",
  quiet: "bg-border-strong",
  s1: "bg-series-1",
  s2: "bg-series-2",
  s3: "bg-series-3",
};

export interface Series {
  label: string;
  tone: Tone;
}

const Key = ({ tone }: { tone: Tone }) => (
  <span
    aria-hidden
    className={cn("size-2.5 flex-none rounded-[3px]", TONE[tone])}
  />
);

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

/**
 * Columns over time, each a stack of its series. Pointing at a column, or
 * walking them with the arrow keys, reads it out above in place of the
 * period's totals.
 */
export function Trend({
  columns,
  empty,
  format,
  label,
  series,
}: {
  columns: readonly Column[];
  /** Said in the chart's place when it has nothing to show. */
  empty: string;
  /** A figure in words, such as an amount of money. */
  format: (value: number) => string;
  /** What the chart shows, for someone who cannot see it. */
  label: string;
  series: readonly Series[];
}) {
  const [active, setActive] = useState<null | number>(null);
  const shown = active === null ? undefined : columns[active];
  const values = series.map((_, index) =>
    shown
      ? (shown.values[index] ?? 0)
      : sum(columns.map((column) => column.values[index] ?? 0)),
  );
  const top = axisTop(
    Math.max(0, ...columns.map((column) => sum(column.values))),
  );
  const nothing = columns.every((column) => sum(column.values) === 0);
  const last = columns.length - 1;
  const marks = [
    ...new Set(
      columns.length >= 5 ? [0, Math.floor(last / 2), last] : [0, last],
    ),
  ];

  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    setActive((at) =>
      Math.min(
        last,
        Math.max(0, at === null ? (step > 0 ? 0 : last) : at + step),
      ),
    );
  };

  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <p className="type-help" aria-live="polite">
            {shown ? shown.label : "All of these days"}
          </p>
          <p className="type-figure tabular-nums">{format(sum(values))}</p>
        </div>
        {series.length > 1 ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {series.map((one, index) => (
              <li
                key={one.label}
                className="type-help flex items-center gap-1.5"
              >
                <Key tone={one.tone} />
                <span>{one.label}</span>
                <span className="font-medium text-foreground tabular-nums">
                  {format(values[index] ?? 0)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {nothing ? (
        <p className="type-help grid h-44 place-items-center rounded-control bg-muted px-4 text-center">
          {empty}
        </p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1.5 print:hidden">
          <div
            aria-hidden
            className="type-help flex h-44 flex-col justify-between text-right text-xs tabular-nums"
          >
            <span className="-translate-y-1/2">{compactCedis(top)}</span>
            <span>{compactCedis(top / 2)}</span>
            <span className="translate-y-1/2">0</span>
          </div>
          <div
            role="group"
            tabIndex={0}
            aria-label={`${label}. Use the left and right arrow keys to read each column.`}
            className="relative h-44 rounded-control-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            onKeyDown={onKeyDown}
            onBlur={() => {
              setActive(null);
            }}
            onPointerLeave={() => {
              setActive(null);
            }}
          >
            <div
              aria-hidden
              className="absolute inset-0 flex flex-col justify-between"
            >
              <span className="border-t border-border" />
              <span className="border-t border-border" />
              <span className="border-t border-border-strong" />
            </div>
            <div className="absolute inset-0 flex items-end">
              {columns.map((column, at) => {
                const filled = column.values
                  .map((value, index) => ({ index, value }))
                  .filter((part) => part.value > 0);
                return (
                  <div
                    key={column.key}
                    className={cn(
                      "flex h-full min-w-0 flex-1 items-end justify-center rounded-t-control-sm px-px transition-surface",
                      active === at && "bg-muted",
                    )}
                    onPointerEnter={() => {
                      setActive(at);
                    }}
                    onPointerDown={() => {
                      setActive(at);
                    }}
                  >
                    <div
                      className="bar-grow flex h-full w-full max-w-6 flex-col-reverse gap-0.5"
                      style={{ animationDelay: `${String(at * 12)}ms` }}
                    >
                      {filled.map((part, order) => (
                        <span
                          key={part.index}
                          className={cn(
                            "flex-none",
                            TONE[series[part.index]?.tone ?? "s1"],
                            order === filled.length - 1 && "rounded-t-[4px]",
                          )}
                          style={{
                            height: `${String((part.value / top) * 100)}%`,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <span />
          <div
            aria-hidden
            className={cn(
              "type-help flex text-xs",
              marks.length > 1 ? "justify-between" : "justify-center",
            )}
          >
            {marks.map((at) => (
              <span key={at}>{columns[at]?.label}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Things ranked by one figure: the name, the figure, and a bar to compare by. */
export function BarList({
  rows,
  tone = "s1",
}: {
  rows: readonly {
    label: string;
    /** A second line under the bar, such as how many were sold. */
    note?: string;
    /** The figure in words. */
    text: string;
    value: number;
  }[];
  tone?: Tone;
}) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ol className="grid max-w-3xl gap-3.5">
      {rows.map((row, at) => (
        <li key={at} className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span
              title={row.label}
              className="type-body line-clamp-1 min-w-0 [overflow-wrap:anywhere]"
            >
              {row.label}
            </span>
            <span className="type-body flex-none font-semibold tabular-nums">
              {row.text}
            </span>
          </div>
          <div aria-hidden className="h-2 rounded-full bg-muted">
            <div
              className={cn("bar-stretch h-full rounded-full", TONE[tone])}
              style={{
                animationDelay: `${String(at * 40)}ms`,
                width:
                  max > 0 && row.value > 0
                    ? `${String(Math.max(2, (row.value / max) * 100))}%`
                    : "0%",
              }}
            />
          </div>
          {row.note ? <span className="type-help">{row.note}</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** One whole in its parts: a bar cut to their shares, and each part named with its figure. */
export function Share({
  parts,
}: {
  parts: readonly {
    label: string;
    /** The figure in words. */
    text: string;
    tone: Tone;
    value: number;
  }[];
}) {
  const total = sum(parts.map((part) => part.value));
  return (
    <div className="grid max-w-3xl gap-3">
      <div
        aria-hidden
        className="bar-stretch flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted"
      >
        {parts
          .filter((part) => part.value > 0)
          .map((part) => (
            <span
              key={part.label}
              className={cn("min-w-1 basis-0", TONE[part.tone])}
              style={{ flexGrow: part.value }}
            />
          ))}
      </div>
      <ul className="grid gap-1.5">
        {parts.map((part) => (
          <li
            key={part.label}
            className="flex items-baseline justify-between gap-3"
          >
            <span className="type-body flex min-w-0 items-center gap-2">
              <Key tone={part.tone} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {part.label}
              </span>
            </span>
            <span className="type-body flex-none tabular-nums">
              <span className="font-semibold">{part.text}</span>
              {total > 0 ? (
                <span className="text-muted-foreground">
                  {` · ${String(Math.round((part.value * 1000) / total) / 10)}%`}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How a figure moved against the days before: an arrow and the words, never colour alone. */
export function Change({
  before,
  now,
  than,
}: {
  before: number;
  now: number;
  /** What it is set against: "the 12 days before". */
  than: string;
}) {
  const moved = change(now, before);
  if (!moved)
    return <span className="type-help">Nothing in {than} to compare with</span>;
  const Icon =
    moved.direction === "up"
      ? TrendingUp
      : moved.direction === "down"
        ? TrendingDown
        : Minus;
  return (
    <span className="type-help flex items-center gap-1.5">
      <Icon
        aria-hidden
        className={cn(
          "size-4 flex-none",
          moved.direction === "up" && "text-success",
          moved.direction === "down" && "text-destructive",
        )}
      />
      <span>
        {moved.direction === "same"
          ? `The same as ${than}`
          : `${String(moved.percent)}% ${moved.direction === "up" ? "more" : "less"} than ${than}`}
      </span>
    </span>
  );
}

/** One figure that leads a page of them, on a surface of its own. */
export function Tile({
  children,
  icon: Icon,
  label,
  value,
}: {
  /** What stands under the figure: how it moved, or what it leaves out. */
  children?: ReactNode;
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="panel grid content-start gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="type-help">{label}</span>
        <span
          aria-hidden
          className="grid size-8 flex-none place-items-center rounded-control bg-primary-tint text-primary-strong"
        >
          <Icon className="size-4" />
        </span>
      </div>
      <p className="font-display text-2xl leading-tight font-bold tracking-tight tabular-nums [overflow-wrap:anywhere]">
        {value}
      </p>
      {children}
    </div>
  );
}

/** A part of a report on a surface of its own, with its name and, perhaps, where it leads. */
export function Panel({
  action,
  children,
  className,
  title,
}: {
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  title: string;
}) {
  return (
    <section className={cn("panel grid content-start gap-4", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="type-section-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
