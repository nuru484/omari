"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * The site's menu on a phone: three bars that turn into a cross, over a
 * sheet the width of the screen. A disclosure, so it opens before any
 * script has run; the script only adds the ways to shut it: choosing a
 * page, pressing anywhere else, and Escape.
 */
export function MobileMenu({ children }: { children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const shut = () => {
      menu.current?.removeAttribute("open");
    };
    const pressed = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        shut();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      shut();
      menu.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", pressed);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", pressed);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <details ref={menu} className="site-menu lg:hidden">
      <summary aria-label="Menu">
        <span aria-hidden />
        <span aria-hidden />
        <span aria-hidden />
      </summary>
      <nav
        aria-label="Site"
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("a"))
            menu.current?.removeAttribute("open");
        }}
      >
        {children}
      </nav>
    </details>
  );
}
