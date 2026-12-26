"use client";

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
 */
export function Slides({
  children,
  className = "",
  dotsClassName = "",
  itemClassName,
  label,
}: {
  children: ReactNode;
  className?: string;
  dotsClassName?: string;
  itemClassName: string;
  label: string;
}) {
  const row = useRef<HTMLUListElement>(null);
  const items = Children.toArray(children);
  const [at, setAt] = useState(0);
  const [stops, setStops] = useState(items.length);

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

  return (
    // Arrives whole: a card still waiting below its place would let the row
    // be dragged up and down, and jump as it was reached.
    <div role="group" aria-label={label} className="site-slides">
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
        </div>
      ) : null}
    </div>
  );
}
