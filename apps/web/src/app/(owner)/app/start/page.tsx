import type { Metadata } from "next";

import { BadgeCheck, Smartphone, Wallet } from "lucide-react";

import { StartForm } from "@/components/start-form";
import { readOffers } from "@/lib/offers-api";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  description: "Sign up for Omari in two minutes and sell today.",
  robots: { follow: true, index: true },
  title: "Start free",
};

/** Signing up on the web (design 7.2): the form, and what it leads to. */
export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<{ phone?: string | string[] }>;
}) {
  const [offers, { phone }] = await Promise.all([readOffers(), searchParams]);
  const promises = [
    {
      body: offers
        ? `Free for ${String(offers.trialDays)} days, with nothing to pay to start.`
        : "Nothing to pay to start.",
      icon: BadgeCheck,
      title: "Sell today",
    },
    {
      body: "Customers pay by MTN, Telecel or AT money, straight to your own number.",
      icon: Wallet,
      title: "Mobile money at your counter",
    },
    {
      body: offers
        ? `Send your Ghana Card and a few details within ${String(offers.verificationDays)} days, from the app, while you keep selling.`
        : "Send your Ghana Card and a few details from the app, while you keep selling.",
      icon: Smartphone,
      title: "Verify later, from your phone",
    },
  ];
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 lg:grid-cols-[1fr_0.9fr] lg:items-start lg:py-14">
      <div className="panel !p-6 sm:!p-8">
        <StartForm
          appUrl={site.appDownloadUrl}
          phone={typeof phone === "string" ? phone.slice(0, 20) : ""}
        />
      </div>
      <aside className="site-ink grid gap-6 overflow-hidden rounded-[1.5rem] p-7 sm:p-9">
        <p className="font-display text-2xl leading-tight font-bold tracking-tight">
          Two minutes from here to your first sale.
        </p>
        <ul className="grid gap-5">
          {promises.map(({ body, icon: Icon, title }) => (
            <li key={title} className="flex gap-3.5">
              <span className="site-glass grid size-10 shrink-0 place-items-center !rounded-xl">
                <Icon aria-hidden className="size-5 text-[var(--site-gold)]" />
              </span>
              <span className="grid gap-0.5">
                <span className="font-semibold">{title}</span>
                <span className="text-sm leading-relaxed text-white/75">
                  {body}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <p className="border-t border-white/15 pt-5 text-sm text-white/65">
          Omari will never ask for your mobile money PIN.
        </p>
      </aside>
    </main>
  );
}
