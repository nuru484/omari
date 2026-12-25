import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";

import { BrandMark } from "@/components/brand-mark";

/** A solid icon at the size of the words around it. Always beside its words. */
export function Fa({
  className,
  icon,
}: {
  className?: string;
  icon: IconDefinition;
}) {
  const [width, height, , , path] = icon.icon;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      height="1em"
      width={`${String(width / height)}em`}
      fill="currentColor"
      className={className}
    >
      <path d={typeof path === "string" ? path : path.join(" ")} />
    </svg>
  );
}

/** The mark above a section's heading: the O of the logo. */
export function Mark({ className = "" }: { className?: string }) {
  return <BrandMark className={`h-13 w-auto ${className}`} />;
}
