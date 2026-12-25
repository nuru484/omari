import type { ReactNode } from "react";

import Image from "next/image";

import { BrandLogo } from "@/components/brand-mark";
import { PHOTOS } from "@/components/site/photos";

/**
 * Where an operator signs in: the site's colours, none of its menu, and a
 * name that says this is not a merchant's door.
 */
export function ConsoleAuthFrame({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <main className="site grid min-h-dvh lg:grid-cols-2">
      <div className="site-shade site-dark site-accents grid content-between gap-10 overflow-hidden p-8 lg:rounded-br-[50px] lg:p-15">
        <Image src={PHOTOS.tomatoes.src} alt="" fill priority sizes="50vw" />
        <BrandLogo className="h-12 w-auto justify-self-start" />
        <p className="font-display text-3xl leading-[1.4] font-bold lg:text-5xl lg:leading-[1.4]">
          Operator <span className="site-accent">console</span>
        </p>
        <p className="hidden text-[#c4c0b7] lg:block">
          For the people who run Omari. Every action here is recorded.
        </p>
      </div>
      <div className="grid content-center justify-items-center p-5 py-12 lg:p-15">
        <div className="site-box w-full max-w-lg p-7 sm:p-12">
          <h1 className="border-b border-black/5 pb-5 font-display text-[1.625rem] leading-[1.4] font-bold">
            {title}
          </h1>
          <div className="pt-8">{children}</div>
        </div>
      </div>
    </main>
  );
}
