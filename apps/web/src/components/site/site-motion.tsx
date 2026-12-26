"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** What arrives as it is scrolled to: headings, cards, pictures and rows. */
const PARTS =
  "main section :is(.site-slides, .site-title, .site-lead, .site-service, .site-card, .site-plan, .site-box, .site-post, .site-faq, .site-reach, img, form, blockquote, li), footer .site-foot";

/**
 * Lets what is below the fold rise into place as it is reached. The page is
 * complete without it: nothing is hidden until this runs, only what is still
 * out of sight ever is, and a visitor who asks for less motion gets none.
 */
export function SiteMotion() {
  const pathname = usePathname();
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver(
      (entries) => {
        let step = 0;
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting || !(target instanceof HTMLElement)) continue;
          // Those that arrive together follow one another, briefly.
          target.style.setProperty("--reveal-wait", `${String(step * 70)}ms`);
          step = Math.min(step + 1, 5);
          target.dataset.reveal = "in";
          seen.unobserve(target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const parts: HTMLElement[] = [];
    for (const part of document.querySelectorAll<HTMLElement>(PARTS)) {
      if (part.getBoundingClientRect().top < window.innerHeight) continue;
      // One movement each: what sits inside a part moves with it.
      if (parts.some((outer) => outer.contains(part))) continue;
      part.dataset.reveal = "wait";
      parts.push(part);
      seen.observe(part);
    }
    return () => {
      seen.disconnect();
      for (const part of parts) delete part.dataset.reveal;
    };
  }, [pathname]);
  return null;
}
