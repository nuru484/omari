"use client";

import {
  Children,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

const GLIDE_MS = 750;
/** How long a card stands before the next one comes. */
const WAIT_MS = 5000;
/** Enough of the same cards that the widest screen never sees the row end. */
const COPIES = 3;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Cards that go round without an end, one at a time, with a dot for each.
 * They stop while a pointer is over them or the keyboard is among them,
 * while they are out of sight, and for a visitor who asks for less motion.
 * A finger slides the row as any other.
 */
export function Carousel({
  children,
  dotsClassName = "",
  itemClassName,
  label,
  names,
  rowClassName = "",
}: {
  children: ReactNode;
  dotsClassName?: string;
  itemClassName: string;
  label: string;
  /** What each card is about, for the button that shows it. */
  names: string[];
  rowClassName?: string;
}) {
  const row = useRef<HTMLUListElement>(null);
  const frame = useRef(0);
  /** The card the row is at or gliding to, counted through the copies. */
  const place = useRef(0);
  const items = Children.toArray(children);
  const count = items.length;
  const [at, setAt] = useState(0);
  /** Starts the wait again where a glide was cut short. */
  const [turn, setTurn] = useState(0);
  const [away, setAway] = useState(true);
  const [over, setOver] = useState(false);
  const [among, setAmong] = useState(false);

  const step = () => {
    const [first, second] = row.current?.children ?? [];
    return first instanceof HTMLElement && second instanceof HTMLElement
      ? second.offsetLeft - first.offsetLeft
      : 0;
  };

  /** Back among the first cards, which look the same from here. */
  const settle = useCallback(() => {
    const list = row.current;
    const width = step();
    if (!list || width === 0) return;
    list.style.scrollSnapType = "";
    if (list.scrollLeft >= count * width - 1) list.scrollLeft -= count * width;
    place.current = Math.round(list.scrollLeft / width);
  }, [count]);

  const go = (by: number) => {
    const list = row.current;
    const width = step();
    if (!list || width === 0) return;
    cancelAnimationFrame(frame.current);
    // Set down one round over, where there is room to go that way.
    const shift =
      place.current + by < 0 ? count : place.current >= count ? -count : 0;
    list.style.scrollSnapType = "none";
    list.scrollLeft += shift * width;
    place.current += shift + by;
    const from = list.scrollLeft;
    const to = place.current * width;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      list.scrollLeft = to;
      settle();
      return;
    }
    const start = performance.now();
    const glide = (now: number) => {
      const t = Math.min(Math.max(now - start, 0) / GLIDE_MS, 1);
      list.scrollLeft = from + (to - from) * ease(t);
      if (t < 1) {
        frame.current = requestAnimationFrame(glide);
      } else {
        frame.current = 0;
        settle();
      }
    };
    frame.current = requestAnimationFrame(glide);
  };

  /** The visitor takes the row in hand. */
  const letGo = () => {
    if (frame.current === 0) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (row.current) row.current.style.scrollSnapType = "";
    setTurn((n) => n + 1);
  };

  useEffect(() => {
    const list = row.current;
    if (!list) return;
    // The copies are for the eye and the pointer; the keyboard has the cards.
    for (const link of list.querySelectorAll<HTMLElement>("[aria-hidden] a"))
      link.tabIndex = -1;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      const width = step();
      if (width === 0) return;
      setAt(Math.round(list.scrollLeft / width) % count);
      clearTimeout(rest);
      rest = setTimeout(() => {
        if (frame.current === 0) settle();
      }, 150);
    };
    list.addEventListener("scroll", read, { passive: true });
    const seen = new IntersectionObserver(([entry]) => {
      setAway(!entry?.isIntersecting);
    });
    seen.observe(list);
    return () => {
      list.removeEventListener("scroll", read);
      seen.disconnect();
      clearTimeout(rest);
      cancelAnimationFrame(frame.current);
    };
  }, [count, settle]);

  const next = useRef(go);
  useEffect(() => {
    next.current = go;
  });
  const held = away || over || among;
  useEffect(() => {
    if (held || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const wait = setTimeout(() => {
      next.current(1);
    }, WAIT_MS);
    return () => {
      clearTimeout(wait);
    };
  }, [at, held, turn]);

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={label}
      className="site-slides"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setOver(true);
      }}
      onPointerLeave={() => {
        setOver(false);
      }}
      onFocus={(event) => {
        setAmong(event.target.matches(":focus-visible"));
      }}
      onBlur={() => {
        setAmong(false);
      }}
    >
      <ul
        ref={row}
        onPointerDown={letGo}
        onWheel={letGo}
        className={`no-scrollbar flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain ${rowClassName}`}
      >
        {Array.from({ length: COPIES }, (_, copy) =>
          items.map((item, index) => (
            <li
              key={`${String(copy)}-${String(index)}`}
              aria-hidden={copy > 0 || undefined}
              className={`shrink-0 snap-start ${itemClassName}`}
            >
              {item}
            </li>
          )),
        )}
      </ul>
      <div className={`site-dots flex ${dotsClassName}`}>
        {names.map((name, index) => (
          <button
            key={name}
            type="button"
            aria-label={`Show ${name}`}
            aria-current={index === at}
            onClick={() => {
              go(index - (place.current % count));
            }}
          />
        ))}
      </div>
    </div>
  );
}
