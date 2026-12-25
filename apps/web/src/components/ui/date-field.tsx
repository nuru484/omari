"use client";

import { CalendarDays } from "lucide-react";
import { type ComponentProps, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LINE_FIELD } from "@/components/ui/select-field";
import { dayWord, toDate, toDay } from "@/lib/day";
import { cn } from "@/lib/utils";

/** One day, picked from a calendar. Holds "2026-12-25", or "" for none. */
export function DateField({
  className,
  clearable = false,
  max,
  min,
  onChange,
  value,
  ...props
}: Omit<ComponentProps<typeof PopoverTrigger>, "onChange" | "value"> & {
  /** The day may be left out, so it can be taken back. */
  clearable?: boolean;
  max?: string;
  min?: string;
  onChange: (day: string) => void;
  value: string;
}) {
  const words = useId();
  const [open, setOpen] = useState(false);
  const chosen = toDate(value);
  const first = min ? toDate(min) : undefined;
  const last = max ? toDate(max) : undefined;
  const pick = (day: string) => {
    onChange(day);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        // The label names it; the day it holds is read after.
        aria-describedby={words}
        className={cn(
          LINE_FIELD,
          "flex cursor-pointer items-center justify-between gap-2 text-left",
          className,
        )}
        {...props}
      >
        <span id={words} className={chosen ? "" : "text-placeholder"}>
          {chosen ? dayWord(value) : "Choose a day"}
        </span>
        <CalendarDays
          aria-hidden
          className="size-4.5 flex-none text-muted-foreground"
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <Calendar
          mode="single"
          required
          selected={chosen}
          defaultMonth={chosen ?? last ?? first ?? new Date()}
          disabled={[
            ...(first ? [{ before: first }] : []),
            ...(last ? [{ after: last }] : []),
          ]}
          {...(last ? { endMonth: last } : {})}
          onSelect={(date) => {
            pick(toDay(date));
          }}
        />
        {clearable && value ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              pick("");
            }}
          >
            No date
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
