"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        data-slot="table"
        className={cn("type-table-body w-full caption-bottom", className)}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn(
        "[&_tr]:h-11 [&_tr]:border-b [&_tr]:border-border [&_tr]:hover:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t border-border bg-surface-raised text-sm font-semibold [&>tr]:last:border-b-0",
        className,
      )}
      {...props}
    />
  );
}

// Rows are separated by the light tint; the stronger border colour is kept
// for the rules that close a section, under the header and above the
// totals. The row height token carries the density, so the cell padding
// below is only the floor a two-line cell needs.
//
// Cells line up on their first line of text, whatever each holds: what is
// the main thing in one column reads across to the main thing in the next,
// and only secondary words fall below. What stands taller than text (a
// button, a badge, a picture) takes less padding, so a row of one line
// keeps its height.
function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "h-(--row-height) border-b border-secondary transition-colors hover:bg-surface-raised has-aria-expanded:bg-surface-raised data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "type-table-header h-10 px-4 text-left align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-4 pt-4.5 pb-3 align-baseline whitespace-nowrap has-data-[slot=badge]:pt-4 has-data-[slot=button]:pt-[0.8125rem] has-[.cell-media]:py-2 [&:has([role=checkbox])]:pr-0 [&_[role=checkbox]]:top-0.5",
        className,
      )}
      {...props}
    />
  );
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
