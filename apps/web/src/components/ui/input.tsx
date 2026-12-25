import * as React from "react";
import { Input as InputPrimitive } from "@base-ui/react/input";

import { cn } from "@/lib/utils";

import { useOverLimit } from "./over-limit";

// A field is one control token tall: 48px on a phone, 38px from the tablet
// up. Focus is a 1px border in primary, with no ring, no glow and no
// browser outline. The placeholder is lighter than any real value, so an
// empty required field reads as empty at a glance. A time field draws the
// browser's own segments instead of a placeholder, so while it holds
// nothing those segments take the same ink.
function Input({
  className,
  type,
  maxLength,
  onChange,
  ...props
}: React.ComponentProps<"input">) {
  const emptyTime = type === "time" && props.value === "";
  const limit = useOverLimit<HTMLInputElement>(
    maxLength,
    props.value,
    props.defaultValue,
    onChange,
  );
  const field = (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-(--control-height) w-full min-w-0 rounded-none border-0 border-b border-border-strong bg-transparent px-0.5 text-base text-foreground transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-placeholder hover:border-faint-foreground focus-visible:border-primary-strong focus-visible:shadow-[0_1px_0_0_var(--primary-strong)] disabled:cursor-not-allowed disabled:border-border disabled:text-faint-foreground aria-invalid:border-destructive md:text-sm",
        emptyTime && "[&::-webkit-datetime-edit]:text-placeholder",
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

export { Input };
