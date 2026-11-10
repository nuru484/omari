import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { Children, type ReactNode } from "react";

import { cn } from "@/lib/utils";

// A badge holds one value from a closed, known set: a status, a type, a
// role, a count. It has no width of its own, is sized by its text,
// and never truncates, so anything longer than a short enum value belongs
// in a text element with a width and an ellipsis instead. This ceiling is
// well above every value in the vocabulary and well below any sentence.
const MAX_BADGE_LENGTH = 30;

// One size, everywhere a badge is drawn: a register's cell, a phone card, a
// record's list, a board card, a dialog. 24px on the 4px grid, 12px type,
// the same at every width and in every tone; the border every variant
// carries (transparent where it is filled) keeps an outlined badge the
// height of a filled one beside it. No call site sizes a badge.
const badgeVariants = cva(
  "group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 rounded-pill border border-transparent px-2.5 text-xs leading-4 font-medium whitespace-nowrap transition-surface focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        // Solid ink is reserved for the terminal states a reader must never
        // misread: money paid, and a hard failure.
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        paid: "bg-success text-background",
        failed: "bg-destructive text-destructive-foreground",
        // Soft tint, dark ink. The word carries the meaning, so the chip
        // still reads in greyscale print and to a colour-blind reader.
        secondary:
          "bg-surface-sunken text-muted-foreground [a]:hover:bg-surface-sunken/70",
        success: "bg-success-tint text-success",
        warning: "bg-warning-tint text-warning",
        destructive:
          "bg-destructive-tint text-destructive focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        info: "bg-primary-tint text-primary-strong",
        // Nothing has happened yet.
        outline:
          "border-border-strong bg-card text-muted-foreground [a]:hover:bg-surface-sunken",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary-strong underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  if (process.env.NODE_ENV !== "production") {
    assertClosedSet(props.children);
  }

  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

// Variable content in a pill either blows out its row, pushes the actions
// column off screen, or truncates into nonsense. It fails here, while it is
// being written, rather than the first time real data arrives.
function assertClosedSet(children: ReactNode) {
  for (const child of Children.toArray(children)) {
    if (typeof child !== "string") continue;
    if (child.length <= MAX_BADGE_LENGTH) continue;
    throw new Error(
      `Badge content is limited to ${String(MAX_BADGE_LENGTH)} characters and holds values from a closed set. Received: "${child}". Render variable text in a sized text element instead.`,
    );
  }
}

export { Badge, badgeVariants };
