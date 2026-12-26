import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/*
 * What stands in for a page while its records come: the same surfaces,
 * columns and rows in the same places, so nothing moves when they arrive.
 * Each is told what it is waiting for: a table its real headings, a record
 * its picture and its parts. Widths follow the row, never chance: the
 * server and the browser must draw the same.
 */

const WIDE = ["w-3/5", "w-2/5", "w-1/2", "w-2/3", "w-[45%]"];
const wide = (at: number) => WIDE[at % WIDE.length];
const times = (count: number) => Array.from({ length: count }, (_, at) => at);

/** Says that something is coming, once, however many shapes stand for it. */
export function Loading({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={cn("grid min-w-0 gap-4", className)}
    >
      {children}
    </div>
  );
}

type End = "badge" | "button" | "money" | "none" | "switch";
const END: Record<Exclude<End, "none">, string> = {
  badge: "h-5 w-16 rounded-full",
  button: "h-[30px] w-20",
  money: "h-4 w-20",
  switch: "h-5 w-9 rounded-full",
};

/** One line of a list: a picture, its words, and what stands at its end. */
function Line({
  at,
  end,
  lines,
  thumb,
}: {
  at: number;
  end: End;
  lines: number;
  thumb: "none" | "round" | "square";
}) {
  return (
    <div className="flex items-center gap-3 border-b py-3 last:border-b-0">
      {thumb === "none" ? null : (
        <Skeleton
          className={cn(
            "size-10 flex-none",
            thumb === "round" && "rounded-full",
          )}
        />
      )}
      <div className="grid min-w-0 flex-1 gap-2">
        <Skeleton className={cn("h-4 max-w-72", wide(at))} />
        {times(lines - 1).map((line) => (
          <Skeleton
            key={line}
            className={cn("h-3 max-w-96", wide(at + line + 2))}
          />
        ))}
      </div>
      {end === "none" ? null : (
        <Skeleton className={cn("flex-none", END[end])} />
      )}
    </div>
  );
}

/** A list of lines, on a surface of its own unless it already has one. */
export function ListSkeleton({
  bare = false,
  end = "none",
  lines = 2,
  rows = 6,
  thumb = "none",
}: {
  /** It stands inside a panel already. */
  bare?: boolean;
  end?: End;
  lines?: number;
  rows?: number;
  thumb?: "none" | "round" | "square";
}) {
  return (
    <Loading className={cn("gap-0", !bare && "panel py-1")}>
      {times(rows).map((at) => (
        <Line key={at} at={at} end={end} lines={lines} thumb={thumb} />
      ))}
    </Loading>
  );
}

/** What a column's cells look like, told by its heading. */
function Cell({
  at,
  heading,
  wrapped,
}: {
  at: number;
  heading: string;
  /** Its cells hold a second, smaller line. */
  wrapped: boolean;
}) {
  if (/^(status|state|outcome|setting|role)$/i.test(heading))
    return (
      <Skeleton
        className={cn("h-5.5 rounded-full", at % 2 ? "w-20" : "w-16")}
      />
    );
  if (/^actions$/i.test(heading))
    return (
      <span className="flex gap-2">
        <Skeleton className="h-[30px] w-14" />
      </span>
    );
  if (
    /^(when|sent|started|made|since|last seen|last day|paid out|day|added)$/i.test(
      heading,
    )
  )
    return <Skeleton className="h-4 w-28" />;
  if (
    /^(items|counts|variants|payments|staff|phones|branches|businesses|used|left|bought|change|code|waiting)$/i.test(
      heading,
    )
  )
    return <Skeleton className={cn("h-4", at % 2 ? "w-10" : "w-8")} />;
  if (
    /amount|total|owes|price|value|cost|fees|paid|wallet|month|texts/i.test(
      heading,
    )
  )
    return <Skeleton className={cn("h-4", at % 2 ? "w-20" : "w-16")} />;
  return (
    <span className="grid flex-1 gap-1.5">
      <Skeleton className={cn("h-4", wide(at))} />
      {wrapped ? <Skeleton className={cn("h-3", wide(at + 2))} /> : null}
    </span>
  );
}

/**
 * A register: on a phone its lines, at the desk a table under its real
 * headings, each cell the shape of what it will hold: a name, an amount, a
 * badge, a button.
 */
export function TableSkeleton({
  columns,
  end = "money",
  from = "50rem",
  right = [],
  rows = 8,
  thumb = "none",
  tick = false,
  two = [],
}: {
  columns: readonly string[];
  /** What a phone's line ends with. */
  end?: End;
  /** How much room the table waits for before it is one. */
  from?: "50rem" | "60rem" | "64rem";
  /** The headings whose cells stand at the right. */
  right?: readonly string[];
  rows?: number;
  thumb?: "none" | "round" | "square";
  /** A box to tick stands before each row. */
  tick?: boolean;
  /** The headings whose cells hold a second line. */
  two?: readonly string[];
}) {
  const [lines, table] = {
    "50rem": ["@[50rem]/main:hidden", "@[50rem]/main:block"],
    "60rem": ["@[60rem]/main:hidden", "@[60rem]/main:block"],
    "64rem": ["@[64rem]/main:hidden", "@[64rem]/main:block"],
  }[from] as [string, string];
  return (
    <Loading>
      <div className={cn("rounded-[14px] bg-card px-4", lines)}>
        {times(rows).map((at) => (
          <Line key={at} at={at} end={end} lines={2} thumb={thumb} />
        ))}
      </div>
      <div
        className={cn("hidden overflow-hidden rounded-[14px] bg-card", table)}
      >
        <table className="w-full table-fixed text-left">
          <thead>
            <tr className="border-b">
              {tick ? <th className="w-12" /> : null}
              {columns.map((column) => (
                <th
                  key={column}
                  className={cn(
                    "type-table-header h-11 px-4 whitespace-nowrap",
                    column === columns[0] && "w-[26%] pl-5",
                    right.includes(column) && "text-right",
                  )}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {times(rows).map((row) => (
              <tr
                key={row}
                className="border-b border-secondary last:border-b-0"
              >
                {tick ? (
                  <td className="pl-5">
                    <Skeleton className="size-4 rounded-full" />
                  </td>
                ) : null}
                {columns.map((column, at) => (
                  <td
                    key={column}
                    className={cn("h-14 px-4", at === 0 && "pl-5")}
                  >
                    <div
                      className={cn(
                        "flex items-center gap-3",
                        right.includes(column) && "justify-end",
                      )}
                    >
                      {at === 0 && thumb !== "none" ? (
                        <Skeleton
                          className={cn(
                            "size-9 flex-none",
                            thumb === "round" && "rounded-full",
                          )}
                        />
                      ) : null}
                      <Cell
                        at={row + at * 2}
                        heading={column}
                        wrapped={two.includes(column)}
                      />
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Loading>
  );
}

/** Figures side by side in one card. */
export function FiguresSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="figure-row grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      {times(count).map((at) => (
        <div key={at} className="grid content-start gap-2.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-28" />
        </div>
      ))}
    </div>
  );
}

/** Named facts, each on a line. */
export function FactsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid">
      {times(rows).map((at) => (
        <div
          key={at}
          className="flex items-center justify-between gap-6 py-2.5"
        >
          <Skeleton className={cn("h-3", at % 2 ? "w-20" : "w-28")} />
          <Skeleton className={cn("h-4", at % 2 ? "w-32" : "w-24")} />
        </div>
      ))}
    </div>
  );
}

/** A card with its heading: what is inside is given, or a few facts. */
export function PanelSkeleton({
  action = false,
  children,
  className,
}: {
  /** A button stands beside the heading. */
  action?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("panel grid content-start gap-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <Skeleton className="h-5 w-36" />
        {action ? <Skeleton className="h-[30px] w-16" /> : null}
      </div>
      {children ?? <FactsSkeleton />}
    </div>
  );
}

/** A record: who or what it is at the side, and beside it its own parts, drawn by the page they belong to. */
export function RecordSkeleton({
  buttons = 2,
  children,
  facts = 4,
  picture = "round",
}: {
  buttons?: number;
  children: ReactNode;
  facts?: number;
  picture?: "round" | "square";
}) {
  return (
    <Loading>
      <div className="grid items-start gap-4 @[56rem]/main:grid-cols-[21rem_minmax(0,1fr)]">
        <div className="panel grid gap-5">
          <div className="grid justify-items-center gap-3 pt-2">
            <Skeleton
              className={cn(
                picture === "round"
                  ? "size-16 rounded-full"
                  : "size-36 rounded-control",
              )}
            />
            {picture === "square" ? (
              <Skeleton className="h-[30px] w-32" />
            ) : null}
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          {buttons > 0 ? (
            <div className="grid gap-2">
              {times(buttons).map((at) => (
                <Skeleton key={at} className="h-(--control-height) w-full" />
              ))}
            </div>
          ) : null}
          <div className="border-t border-dashed border-border-strong pt-2">
            <FactsSkeleton rows={facts} />
          </div>
        </div>
        <div className="grid min-w-0 gap-4">{children}</div>
      </div>
    </Loading>
  );
}

/** Cards side by side: plans, bundles, reports to open. */
export function CardsSkeleton({
  className = "sm:grid-cols-2 xl:grid-cols-3",
  count = 6,
  lines = 3,
}: {
  className?: string;
  count?: number;
  lines?: number;
}) {
  return (
    <Loading className={className}>
      {times(count).map((at) => (
        <div key={at} className="panel grid content-start gap-3">
          <Skeleton className="h-5 w-32" />
          {times(lines).map((line) => (
            <Skeleton key={line} className={cn("h-3", wide(at + line))} />
          ))}
        </div>
      ))}
    </Loading>
  );
}

/** A form: a label over its box, as many times as there are fields. */
export function FormSkeleton({
  className,
  fields = 4,
}: {
  className?: string;
  fields?: number;
}) {
  return (
    <Loading className={cn("gap-5", className)}>
      {times(fields).map((at) => (
        <div key={at} className="grid gap-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-(--control-height) w-full" />
        </div>
      ))}
      <Skeleton className="h-(--control-height) w-28" />
    </Loading>
  );
}

const BARS = [45, 70, 55, 85, 60, 95, 40, 75, 65, 50, 80, 58];

/** A chart: its bars standing on their line. */
export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex h-56 items-end gap-2 border-b pb-px sm:gap-3",
        className,
      )}
    >
      {BARS.map((height, at) => (
        <Skeleton
          key={at}
          className="min-w-0 flex-1 rounded-b-none"
          style={{ height: `${String(height)}%` }}
        />
      ))}
    </div>
  );
}

/** The poster of a shop's QR code, as it prints. */
export function PosterSkeleton() {
  return (
    <Loading>
      <div className="grid w-full justify-items-center gap-3 rounded-[14px] border bg-card p-6">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-4 w-44" />
        <Skeleton className="aspect-square w-full max-w-64" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-6 w-24" />
      </div>
    </Loading>
  );
}
