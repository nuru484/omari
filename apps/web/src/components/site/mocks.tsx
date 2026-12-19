import type { ReactNode } from "react";

import {
  Check,
  MessageSquareText,
  QrCode,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import Image from "next/image";

import type { Photo } from "./photos";

/*
 * Pictures of the product, drawn in the page rather than photographed: they
 * stay sharp on a cheap screen and weigh nothing. Each is an illustration,
 * hidden from a screen reader, which is told in words what it shows.
 */

const BASKET = [
  { name: "Milo 400g", price: "90.00", qty: 2 },
  { name: "Ideal Milk 160g", price: "36.00", qty: 3 },
  { name: "Gino Tomato Mix 70g", price: "20.00", qty: 4 },
];

/** The counter on a phone: a basket, its total, and the ways to be paid. */
export function PhoneMock() {
  return (
    <div className="site-shadow w-[17.5rem] rounded-[2.4rem] border border-white/15 bg-[#0b0f2c] p-2.5">
      <div className="overflow-hidden rounded-[1.9rem] bg-[#f4f6f8] text-foreground">
        <div className="flex items-center justify-between bg-white px-4 pt-4 pb-3">
          <div>
            <p className="font-display text-[0.9375rem] leading-tight font-bold">
              Adwoa&apos;s Provisions
            </p>
            <p className="text-[0.6875rem] text-muted-foreground">
              Main branch
            </p>
          </div>
          <span className="rounded-full bg-success-tint px-2 py-0.5 text-[0.625rem] font-semibold text-success">
            Synced
          </span>
        </div>
        <div className="grid gap-2 p-3">
          <div className="rounded-2xl bg-primary p-3.5 text-white">
            <p className="text-[0.6875rem] text-white/70">Today</p>
            <p className="font-display text-[1.5rem] leading-tight font-bold tracking-tight">
              GHS 1,240.50
            </p>
            <p className="text-[0.6875rem] text-white/70">23 sales</p>
          </div>
          <div className="rounded-2xl bg-white p-3">
            <p className="text-[0.6875rem] font-semibold text-muted-foreground">
              Basket
            </p>
            <ul className="mt-1.5 grid gap-1.5">
              {BASKET.map((line) => (
                <li
                  key={line.name}
                  className="flex items-baseline justify-between gap-2 text-[0.75rem]"
                >
                  <span className="truncate">
                    <span className="mr-1.5 font-semibold text-primary">
                      {line.qty}×
                    </span>
                    {line.name}
                  </span>
                  <span className="font-medium tabular-nums">{line.price}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2.5 flex items-baseline justify-between border-t pt-2">
              <span className="text-[0.75rem] font-semibold">Total</span>
              <span className="font-display text-[1.0625rem] font-bold tabular-nums">
                GHS 146.00
              </span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5 pb-2 text-center text-[0.6875rem] font-semibold">
            <span className="rounded-xl bg-white py-2.5">Cash</span>
            <span className="rounded-xl bg-primary py-2.5 text-white">
              MoMo
            </span>
            <span className="rounded-xl bg-white py-2.5">Credit</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const TONES = {
  gold: "bg-[#fff4d1] text-[#8a5a00]",
  mint: "bg-success-tint text-success",
  primary: "bg-primary-tint text-primary",
} as const;

/** One moment of a shop's day, lifted out beside the phone. */
export function Glimpse({
  className = "",
  detail,
  icon,
  label,
  tone,
  value,
}: {
  className?: string;
  detail: string;
  icon: ReactNode;
  label: string;
  tone: keyof typeof TONES;
  value: string;
}) {
  return (
    <div
      className={`site-shadow flex w-max max-w-[15rem] items-center gap-3 rounded-2xl bg-white p-3 pr-4 text-foreground ${className}`}
    >
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-xl ${TONES[tone]}`}
      >
        {icon}
      </span>
      <span className="grid">
        <span className="text-[0.6875rem] font-medium text-muted-foreground">
          {label}
        </span>
        <span className="font-display text-[0.9375rem] leading-tight font-bold">
          {value}
        </span>
        <span className="text-[0.6875rem] text-muted-foreground">{detail}</span>
      </span>
    </div>
  );
}

/** The phone with three moments of the day around it. */
export function HeroScene() {
  return (
    <div className="relative mx-auto w-max">
      <p className="sr-only">
        The Omari app on a phone: today&apos;s sales, a basket of three items
        totalling GHS 146.00, and buttons to take cash, mobile money or credit.
      </p>
      <div aria-hidden>
        <div
          className="site-arrive"
          style={{ "--i": 2 } as React.CSSProperties}
        >
          <PhoneMock />
        </div>
        <div
          className="site-arrive absolute top-12 -left-44 hidden sm:block lg:hidden xl:block"
          style={{ "--i": 4 } as React.CSSProperties}
        >
          <Glimpse
            className="site-float"
            tone="mint"
            icon={<Check className="size-4" strokeWidth={3} />}
            label="Paid by mobile money"
            value="GHS 146.00"
            detail="MTN, 024 ••• 4567"
          />
        </div>
        <div
          className="site-arrive absolute top-[44%] -right-40 hidden sm:block lg:-right-32 xl:-right-36"
          style={{ "--i": 5 } as React.CSSProperties}
        >
          <Glimpse
            className="site-float site-float-late"
            tone="gold"
            icon={<TriangleAlert className="size-4" />}
            label="Running low"
            value="Milo 400g"
            detail="3 left on the shelf"
          />
        </div>
        <div
          className="site-arrive absolute -bottom-6 -left-36 hidden sm:block lg:hidden xl:block"
          style={{ "--i": 6 } as React.CSSProperties}
        >
          <Glimpse
            className="site-float"
            tone="primary"
            icon={<MessageSquareText className="size-4" />}
            label="Receipt"
            value="Sent by SMS"
            detail="No printer needed"
          />
        </div>
      </div>
    </div>
  );
}

/**
 * A frame for the pictures further down the page. Given a photograph, the
 * picture stands on its corner, on a block of the warm colour.
 */
function Frame({
  children,
  photo,
  says,
}: {
  children: ReactNode;
  photo?: Photo | undefined;
  says: string;
}) {
  if (!photo)
    return (
      <div className="site-reveal site-soft rounded-[var(--site-leaf)] p-4 sm:p-9">
        <p className="sr-only">{says}</p>
        <div
          aria-hidden
          className="site-shadow rounded-[var(--site-leaf)] bg-white p-4 sm:p-6"
        >
          {children}
        </div>
      </div>
    );
  return (
    <div className="site-reveal relative pb-14 sm:pb-20">
      <div
        aria-hidden
        className="absolute top-12 right-0 bottom-6 left-[14%] rounded-[var(--site-leaf)] bg-[var(--site-accent)] sm:bottom-10"
      />
      <div className="site-photo relative ml-auto aspect-[4/5] w-[80%]">
        <Image
          src={photo.src}
          alt={photo.alt}
          fill
          sizes="(min-width: 1024px) 28rem, 80vw"
          className="object-cover"
        />
      </div>
      <p className="sr-only">{says}</p>
      <div
        aria-hidden
        className="site-shadow absolute bottom-0 left-0 w-[min(100%,25rem)] rounded-[var(--site-leaf)] bg-white p-4 sm:p-5"
      >
        {children}
      </div>
    </div>
  );
}

/** Being paid: the shop's code, and the payment landing. */
export function PayMock({ photo }: { photo?: Photo }) {
  return (
    <Frame
      photo={photo}
      says="A customer scans the shop's QR code and pays GHS 45.00 by mobile money; the sale shows as paid."
    >
      <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr]">
        <div className="mx-auto grid size-36 place-items-center rounded-2xl border-2 border-dashed border-primary/30 bg-primary-tint/50">
          <QrCode className="size-24 text-primary" strokeWidth={1.25} />
        </div>
        <div className="grid gap-2.5">
          <p className="text-xs font-semibold text-muted-foreground">
            Scan to pay Adwoa&apos;s Provisions
          </p>
          <p className="font-display text-3xl font-bold tracking-tight">
            GHS 45.00
          </p>
          <div className="flex flex-wrap gap-1.5 text-[0.6875rem] font-semibold">
            {["MTN", "Telecel", "AT"].map((network) => (
              <span key={network} className="rounded-full bg-muted px-2.5 py-1">
                {network}
              </span>
            ))}
          </div>
          <p className="flex items-center gap-2 rounded-xl bg-success-tint px-3 py-2 text-xs font-semibold text-success">
            <Check className="size-4" strokeWidth={3} />
            Paid. The sale is closed on your phone.
          </p>
        </div>
      </div>
    </Frame>
  );
}

const SHELF = [
  { left: "48", name: "Ideal Milk 160g", note: "In stock", tone: "ok" },
  { left: "3", name: "Milo 400g", note: "Running low", tone: "low" },
  {
    left: "20",
    name: "Paracetamol 500mg",
    note: "Expires in 21 days",
    tone: "low",
  },
  { left: "112", name: "Gino Tomato Mix 70g", note: "In stock", tone: "ok" },
] as const;

/** The shelf: what is left, what is running low, what is about to expire. */
export function StockMock({ photo }: { photo?: Photo }) {
  return (
    <Frame
      photo={photo}
      says="A stock list of four products, with one running low and one close to its expiry date."
    >
      <div className="flex items-center justify-between">
        <p className="font-display text-base font-bold">Stock</p>
        <span className="rounded-full bg-[#fff4d1] px-2.5 py-1 text-[0.6875rem] font-semibold text-[#8a5a00]">
          2 need a look
        </span>
      </div>
      <ul className="mt-3 grid divide-y">
        {SHELF.map((item) => (
          <li
            key={item.name}
            className="flex items-center justify-between gap-3 py-2.5"
          >
            <span className="grid">
              <span className="text-sm font-medium">{item.name}</span>
              <span
                className={`text-xs ${item.tone === "low" ? "font-semibold text-[#8a5a00]" : "text-muted-foreground"}`}
              >
                {item.note}
              </span>
            </span>
            <span className="font-display text-lg font-bold tabular-nums">
              {item.left}
            </span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const WEEK = [
  { day: "Mon", height: 46 },
  { day: "Tue", height: 62 },
  { day: "Wed", height: 54 },
  { day: "Thu", height: 78 },
  { day: "Fri", height: 92 },
  { day: "Sat", height: 100 },
  { day: "Sun", height: 38 },
];

/** The week, as the owner sees it from anywhere. */
export function ReportMock() {
  return (
    <Frame says="A week of sales as a bar chart, with the totals taken by cash, mobile money and credit.">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">
            This week
          </p>
          <p className="font-display text-3xl font-bold tracking-tight">
            GHS 8,912.00
          </p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full bg-success-tint px-2.5 py-1 text-xs font-semibold text-success">
          <TrendingUp className="size-3.5" />
          Up on last week
        </span>
      </div>
      <div className="mt-5 flex h-32 gap-2">
        {WEEK.map((bar) => (
          <div key={bar.day} className="flex flex-1 flex-col gap-1.5">
            <div className="flex flex-1 items-end">
              <div
                className="bar-grow w-full origin-bottom rounded-t-md bg-series-1"
                style={{ height: `${String(bar.height)}%` }}
              />
            </div>
            <span className="text-center text-[0.625rem] text-muted-foreground">
              {bar.day}
            </span>
          </div>
        ))}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          ["Cash", "4,120"],
          ["MoMo", "3,960"],
          ["Credit", "832"],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted py-2">
            <dt className="text-[0.6875rem] text-muted-foreground">{label}</dt>
            <dd className="font-display text-sm font-bold tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Frame>
  );
}
