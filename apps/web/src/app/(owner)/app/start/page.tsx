import { BadgeCheck, Smartphone, Wallet } from "lucide-react";

import { Cover, SiteShell } from "@/components/site/site-shell";
import { StartForm } from "@/components/start-form";
import { readOffers } from "@/lib/offers-api";
import { site, STAND_IN_CONTACT } from "@/lib/site";
import { pageMetadata, siteRobots } from "@/lib/page-metadata";

export const generateMetadata = async () => ({
  ...pageMetadata("/app/start"),
  robots: await siteRobots(),
});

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
    <SiteShell contact={offers?.contact ?? STAND_IN_CONTACT}>
      <Cover title="Start free" />
      <section className="site-wrap pt-12 lg:pt-20">
        <div className="site-box grid gap-x-16 gap-y-14 px-5 py-10 sm:px-10 lg:grid-cols-[1.15fr_1fr] lg:px-15 lg:py-16">
          <StartForm
            appUrl={site.appDownloadUrl}
            phone={typeof phone === "string" ? phone.slice(0, 20) : ""}
          />
          <aside className="grid content-start gap-9">
            <h2 className="font-display text-[2rem] leading-[1.4] font-bold">
              Two Minutes To
              <span className="site-accent block">Your First Sale</span>
            </h2>
            <ul className="grid gap-8">
              {promises.map(({ body, icon: Icon, title }) => (
                <li key={title} className="site-reach flex gap-5">
                  <span className="site-tile site-tile-solid size-15">
                    <Icon aria-hidden className="size-7" strokeWidth={1.8} />
                  </span>
                  <div>
                    <h3 className="font-display text-xl leading-[1.4] font-bold">
                      {title}
                    </h3>
                    <p className="site-text">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="site-text">
              Omari will never ask for your mobile money PIN.
            </p>
          </aside>
        </div>
      </section>
    </SiteShell>
  );
}
