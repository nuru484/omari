"use client";

import { Money, type ProductRow } from "@omari/core";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** "GHS 4.50" from pesewas on the wire. */
export const money = (wire: string) => Money.format(Money.fromWire(wire));

/** What a product sells for: one price, or its lowest and highest. */
export function priceRange(row: Pick<ProductRow, "priceFrom" | "priceTo">) {
  if (row.priceFrom === null || row.priceTo === null) return "No price";
  return row.priceFrom === row.priceTo
    ? money(row.priceFrom)
    : `${money(row.priceFrom)} to ${money(row.priceTo)}`;
}

export const KIND_WORDS = {
  STOCKED: "Counted in stock",
  UNTRACKED: "Not counted",
} as const;

/** The platform's own select, dressed as the kit's fields: it opens the phone's picker. */
export function NativeSelect({
  className,
  ...props
}: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-(--control-height) w-full min-w-0 rounded-control border border-border-strong bg-card px-3 text-base text-foreground outline-none hover:border-faint-foreground focus-visible:border-primary disabled:cursor-not-allowed disabled:bg-muted aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

/** A product's picture, or a quiet square with its first letter where it has none. */
export function Thumb({
  className,
  imageUrl,
  name,
}: {
  className?: string;
  imageUrl: null | string;
  name: string;
}) {
  const box = cn(
    "size-10 shrink-0 overflow-hidden rounded-control border bg-muted",
    className,
  );
  return imageUrl ? (
    // A picture kept by the API under its own address; nothing for next/image to resize.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/v1${imageUrl}`}
      alt=""
      loading="lazy"
      className={cn(box, "object-cover")}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        box,
        "type-body flex items-center justify-center font-semibold text-muted-foreground",
      )}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
