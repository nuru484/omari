"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { site } from "@/lib/site";

/** The site's pages, with the one being read marked. */
export function SiteNav() {
  const pathname = usePathname();
  return site.nav.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={pathname === item.href ? "page" : undefined}
      className="site-navlink"
    >
      {item.label}
    </Link>
  ));
}
