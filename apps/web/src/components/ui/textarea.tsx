import * as React from "react";

import { cn } from "@/lib/utils";

import { useOverLimit } from "./over-limit";

// The same field skin as Input, grown for prose: it auto-sizes to its
// content and the user can drag it taller, never wider.
function Textarea({
  className,
  maxLength,
  onChange,
  ...props
}: React.ComponentProps<"textarea">) {
  const limit = useOverLimit<HTMLTextAreaElement>(
    maxLength,
    props.value,
    props.defaultValue,
    onChange,
  );
  const field = (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full resize-y rounded-none border-0 border-b border-border-strong bg-transparent px-0.5 py-3 text-base leading-[1.6] text-foreground transition-colors outline-none placeholder:text-placeholder hover:border-faint-foreground focus-visible:border-primary-strong focus-visible:shadow-[0_1px_0_0_var(--primary-strong)] disabled:cursor-not-allowed disabled:border-border disabled:text-faint-foreground aria-invalid:border-destructive md:py-2.5 md:text-sm",
        className,
      )}
      {...props}
      onChange={limit.handleChange}
      {...(limit.over
        ? {
            "aria-invalid": true,
            "aria-describedby": [props["aria-describedby"], limit.id]
              .filter(Boolean)
              .join(" "),
          }
        : {})}
    />
  );
  return limit.warning ? (
    <>
      {field}
      {limit.warning}
    </>
  ) : (
    field
  );
}

export { Textarea };
