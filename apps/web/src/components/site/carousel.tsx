"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import {
  Children,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

const GLIDE_MS = 750;
/** Enough of the same cards that the widest screen never sees the row end. */
const COPIES = 3;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Cards that go round without an end, one at a time. The bar of the card
 * being shown fills as it waits (`.site-reel` in globals.css) and the next
 * card comes when it is full, so whatever holds the bar holds the cards:
 * a pointer over them, the keyboard among them, being out of sight, or a
 * visitor who asks for less motion. A finger slides the row as any other.
 */
export function Carousel({
  children,
  itemClassName,
  label,
  names,
}: {
  children: ReactNode;
  itemClassName: string;
  label: string;
  /** What each card is about, for the button that shows it. */
  names: string[];
}) {
  const row = useRef<HTMLUListElement>(null);
  const frame = useRef(0);
  /** The card the row is at or gliding to, counted through the copies. */
  const place = useRef(0);
  const items = Children.toArray(children);
  const count = items.length;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  /** Starts the bar again where a glide was cut short. */
  const [turn, setTurn] = useState(0);
  const [away, setAway] = useState(true);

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

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={label}
      className="site-slides site-reel"
      data-held={away || undefined}
    >
      <ul
        ref={row}
        onPointerDown={letGo}
        onWheel={letGo}
        className="site-reel-row no-scrollbar flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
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
      <div className="site-reel-bar">
        <div className="flex">
          {names.map((name, index) => (
            <button
              key={name}
              type="button"
              aria-label={`Show ${name}`}
              aria-current={index === at}
              className="site-reel-mark"
              onClick={() => {
                go(index - (place.current % count));
              }}
            >
              <span>
                {index === at ? (
                  <span
                    key={turn}
                    data-testid="wait"
                    className={playing ? "site-reel-wait" : undefined}
                    onAnimationEnd={() => {
                      go(1);
                    }}
                  />
                ) : null}
              </span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label={playing ? "Stop moving" : "Start moving"}
            className="site-reel-key site-reel-quiet motion-reduce:hidden"
            onClick={() => {
              setPlaying(!playing);
            }}
          >
            {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          </button>
          <button
            type="button"
            aria-label="Previous"
            className="site-reel-key"
            onClick={() => {
              go(-1);
            }}
          >
            <ChevronLeft aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Next"
            className="site-reel-key"
            onClick={() => {
              go(1);
            }}
          >
            <ChevronRight aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
