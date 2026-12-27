"use client";

import { Pause, Play } from "lucide-react";
import {
  Children,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * A row that slides sideways under a finger, with a dot for each place it
 * can stop. The browser does the sliding; the dots only follow and lead.
 * With `moves` it also goes on by itself, one place at a time and round
 * again, but never under a pointer or the keyboard, out of sight, or for a
 * visitor who asks for less motion.
 */
const PLACE_MS = 4000;

export function Slides({
  children,
  className = "",
  dotsClassName = "",
  itemClassName,
  label,
  moves = false,
}: {
  children: ReactNode;
  className?: string;
  dotsClassName?: string;
  itemClassName: string;
  label: string;
  moves?: boolean;
}) {
  const group = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const items = Children.toArray(children);
  const [at, setAt] = useState(0);
  const [stops, setStops] = useState(items.length);
  const [playing, setPlaying] = useState(moves);

  const step = () => {
    const [first, second] = row.current?.children ?? [];
    return first instanceof HTMLElement && second instanceof HTMLElement
      ? second.offsetLeft - first.offsetLeft
      : 0;
  };
  const read = useCallback(() => {
    const list = row.current;
    const width = step();
    if (!list || width === 0) return;
    const last = Math.ceil(
      (list.scrollWidth - list.clientWidth) / width - 0.05,
    );
    setStops(last + 1);
    setAt(
      list.scrollLeft + list.clientWidth >= list.scrollWidth - 2
        ? last
        : Math.round(list.scrollLeft / width),
    );
  }, []);
  useEffect(() => {
    read();
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener("resize", read);
    };
  }, [read]);
  // Counted again from each place reached, so a swipe gets its full wait.
  useEffect(() => {
    if (!playing || stops < 2) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A finger leaves :hover behind it: only a real pointer holds the row.
    const held = matchMedia("(hover: hover)").matches
      ? ":hover, :has(:focus-visible)"
      : ":has(:focus-visible)";
    const timer = setInterval(() => {
      const box = group.current;
      if (!box || document.hidden || box.matches(held)) return;
      const { bottom, top } = box.getBoundingClientRect();
      if (bottom < 0 || top > window.innerHeight) return;
      row.current?.scrollTo({ left: at + 1 < stops ? (at + 1) * step() : 0 });
    }, PLACE_MS);
    return () => {
      clearInterval(timer);
    };
  }, [at, playing, stops]);

  return (
    // Arrives whole: a card still waiting below its place would let the row
    // be dragged up and down, and jump as it was reached.
    <div ref={group} role="group" aria-label={label} className="site-slides">
      <ul
        ref={row}
        tabIndex={0}
        onScroll={read}
        className={`no-scrollbar flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain motion-safe:scroll-smooth ${className}`}
      >
        {items.map((item, index) => (
          <li key={index} className={`shrink-0 snap-start ${itemClassName}`}>
            {item}
          </li>
        ))}
      </ul>
      {stops > 1 ? (
        <div className={`site-dots flex ${dotsClassName}`}>
          {Array.from({ length: stops }, (_, index) => (
            <button
              key={index}
              type="button"
              aria-label={`Show ${String(index + 1)} of ${String(stops)}`}
              aria-current={index === at}
              onClick={() => {
                row.current?.scrollTo({ left: index * step() });
              }}
            />
          ))}
          {moves ? (
            <button
              type="button"
              aria-label={playing ? "Stop moving" : "Start moving"}
              className="ml-2 before:!hidden motion-reduce:!hidden"
              onClick={() => {
                setPlaying(!playing);
              }}
            >
              {playing ? (
                <Pause aria-hidden className="size-4" />
              ) : (
                <Play aria-hidden className="size-4" />
              )}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
