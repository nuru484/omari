"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { dayWord, shiftPeriod, toDate, toDay } from "@/lib/day";

export interface Period {
  from: string;
  to: string;
}

const ARROW =
  "grid size-11 flex-none cursor-pointer place-items-center transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40";

/**
 * The days a page is about, as one chip: the arrows step by the same number
 * of days, and the middle opens a calendar beside the usual choices. Two
 * presses on the calendar make a period, in either order; with `single`,
 * one press is the day.
 */
export function PeriodChip({
  max,
  onChange,
  presets,
  single = false,
  value,
}: {
  max: string;
  onChange: (period: Period) => void;
  /** Both ends empty is every day. */
  presets: readonly (Period & { label: string })[];
  single?: boolean;
  value: Period;
}) {
  const [open, setOpen] = useState(false);
  // The first of the two presses, while the second is awaited.
  const [start, setStart] = useState<string>();
  const { from, to } = value;
  const some = from !== "" && to !== "";
  const last = toDate(max);
  const choose = (period: Period) => {
    onChange(period);
    setStart(undefined);
    setOpen(false);
  };
  const press = (day: string) => {
    if (single) choose({ from: day, to: day });
    else if (start === undefined) setStart(day);
    else
      choose(day < start ? { from: day, to: start } : { from: start, to: day });
  };
  const marked = start === undefined ? value : { from: start, to: start };
  return (
    <div className="flex w-full items-stretch overflow-hidden rounded-control border border-border-strong bg-card sm:w-fit">
      <button
        type="button"
        aria-label={single ? "The day before" : "The dates before"}
        disabled={!some}
        className={ARROW}
        onClick={() => {
          onChange(shiftPeriod(value, -1, max));
        }}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </button>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setStart(undefined);
        }}
      >
        <PopoverTrigger className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2.5 border-x px-4 text-sm whitespace-nowrap transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <CalendarDays
            aria-hidden
            className="size-5 flex-none text-muted-foreground"
          />
          <span className="sr-only">{single ? "Day: " : "Dates: "}</span>
          {!some
            ? "Every day"
            : from === to
              ? dayWord(from)
              : `${dayWord(from)} - ${dayWord(to)}`}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-auto max-w-[calc(100vw-1.5rem)] gap-4 p-3 sm:flex-row"
        >
          <div className="grid justify-items-center gap-1">
            <Calendar
              mode="range"
              selected={{ from: toDate(marked.from), to: toDate(marked.to) }}
              defaultMonth={toDate(to) ?? last ?? new Date()}
              {...(last ? { disabled: { after: last }, endMonth: last } : {})}
              onDayClick={(date, modifiers) => {
                if (!modifiers.disabled) press(toDay(date));
              }}
            />
            {single ? null : (
              <p role="status" className="type-help">
                {start === undefined
                  ? "Press the first day, then the last."
                  : `From ${dayWord(start)}. Now the last day.`}
              </p>
            )}
          </div>
          <ul
            aria-label="Quick choices"
            className="grid flex-none content-start gap-0.5 max-sm:grid-cols-2 sm:w-36 sm:border-l sm:pl-3"
          >
            {presets.map((preset) => (
              <li key={preset.label}>
                <button
                  type="button"
                  aria-pressed={preset.from === from && preset.to === to}
                  className="min-h-10 w-full cursor-pointer rounded-control px-3 text-left text-sm transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary-tint aria-pressed:font-semibold aria-pressed:text-primary-strong"
                  onClick={() => {
                    choose({ from: preset.from, to: preset.to });
                  }}
                >
                  {preset.label}
                </button>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      <button
        type="button"
        aria-label={single ? "The day after" : "The dates after"}
        disabled={!some || to >= max}
        className={ARROW}
        onClick={() => {
          onChange(shiftPeriod(value, 1, max));
        }}
      >
        <ChevronRight aria-hidden className="size-5" />
      </button>
    </div>
  );
}
