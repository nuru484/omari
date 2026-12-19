"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { site } from "@/lib/site";
import { cn } from "@/lib/utils";

/** The site's pages, with the one being read marked. */
export function SiteNav({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <>
      {site.nav.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={pathname === item.href ? "page" : undefined}
          className={cn(
            "rounded-full px-3.5 py-2 text-[0.9375rem] font-medium text-foreground/75 transition-surface hover:text-primary aria-[current=page]:bg-primary-tint aria-[current=page]:text-primary",
            className,
          )}
        >
          {item.label}
        </Link>
      ))}
    </>
  );
}
