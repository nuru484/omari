"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { ChevronDown } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

// Two shapes, one set of grades. A notice is a bordered, tinted block that
// sits inside content; a banner runs the full width above content and is
// held by a two-pixel rule in its grade colour. Neither floats, so neither
// carries a shadow. Colour never carries the meaning on its own: every
// grade still says in words what happened.
const alertVariants = cva(
  "group/alert relative w-full text-left text-sm *:[svg]:shrink-0 *:[svg]:text-current *:data-[slot=alert-description]:text-current/90",
  {
    variants: {
      variant: {
        default:
          "border-border bg-card text-card-foreground *:data-[slot=alert-description]:text-muted-foreground",
        information: "border-primary/30 bg-primary-tint text-primary-strong",
        success: "border-success/30 bg-success-tint text-success",
        warning: "border-warning/30 bg-warning-tint text-warning",
        destructive:
          "border-destructive/30 bg-destructive-tint text-destructive",
      },
      layout: {
        notice:
          "grid gap-x-3 gap-y-1 rounded-lg border px-4 py-3.5 has-data-[slot=alert-action]:pr-18 has-[>svg]:grid-cols-[auto_1fr] *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg:not([class*='size-'])]:size-4.5",
        banner:
          "flex flex-wrap items-center gap-x-3 gap-y-1 border-t-2 px-4 py-3 *:[svg:not([class*='size-'])]:size-4",
      },
    },
    compoundVariants: [
      {
        layout: "banner",
        variant: "default",
        className:
          "border-t-muted-foreground bg-secondary text-secondary-foreground",
      },
      {
        layout: "banner",
        variant: "information",
        className: "border-t-primary",
      },
      { layout: "banner", variant: "success", className: "border-t-success" },
      { layout: "banner", variant: "warning", className: "border-t-warning" },
      {
        layout: "banner",
        variant: "destructive",
        className: "border-t-destructive",
      },
    ],
    defaultVariants: {
      variant: "default",
      layout: "notice",
    },
  },
);

// What a folded notice tells its title and its description about each
// other. Outside a folding notice there is no context, and both read as
// they always have.
interface AlertFoldValue {
  bodyId: string;
  folded: boolean;
  toggle: () => void;
}

const AlertFoldContext = React.createContext<AlertFoldValue | null>(null);

function Alert({
  className,
  variant,
  layout = "notice",
  folding,
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & {
    // At every width a notice with a paragraph under its heading folds to
    // that heading, because the whole of it takes room the reader came for
    // something else in. A banner and a notice with nothing but a heading
    // have nothing to fold, and a refusal drawn under a control never
    // folds, because the reader is looking at the control and the reason
    // is the answer to it.
    folding?: boolean;
  }) {
  const [open, setOpen] = React.useState(false);
  const bodyId = React.useId();
  const parts = React.Children.toArray(children);
  const hasBody = parts.some(
    (child) => React.isValidElement(child) && child.type === AlertDescription,
  );
  // The heading is the control that unfolds the body, so a notice with no
  // heading has nothing to fold to and reads whole.
  const hasTitle = parts.some(
    (child) => React.isValidElement(child) && child.type === AlertTitle,
  );
  const folds =
    (folding ?? layout === "notice") &&
    variant !== "destructive" &&
    hasBody &&
    hasTitle;
  const toggle = React.useCallback(() => {
    setOpen((was) => !was);
  }, []);
  const fold = React.useMemo<AlertFoldValue>(
    () => ({ bodyId, folded: folds && !open, toggle }),
    [bodyId, folds, open, toggle],
  );

  return (
    <div
      data-slot="alert"
      data-layout={layout}
      role="alert"
      className={cn(alertVariants({ variant, layout }), className)}
      {...props}
    >
      {folds ? (
        <AlertFoldContext value={fold}>{children}</AlertFoldContext>
      ) : (
        children
      )}
    </div>
  );
}

const TITLE_CLASS =
  "min-w-0 font-semibold [overflow-wrap:anywhere] group-has-[>svg]/alert:col-start-2 group-data-[layout=banner]/alert:flex-1 group-data-[layout=banner]/alert:font-normal [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground";

function AlertTitle({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  const fold = React.useContext(AlertFoldContext);

  return (
    <div
      data-slot="alert-title"
      className={cn(TITLE_CLASS, className)}
      {...props}
    >
      {/* Inside a folding notice the heading itself is the control that
          unfolds it, so the state sits on what the reader presses and the
          chevron turns with it. There is no second control, and the target
          takes the notice's own padding through a pseudo-element rather
          than growing the row. */}
      {fold ? (
        // The button lies under the heading and fills its row, so the
        // whole heading still unfolds the notice; the words and the chevron
        // sit above it and let a press through, except a link in the
        // heading, which takes its own press and is never inside a button.
        <div className="relative flex w-full items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={!fold.folded}
            aria-controls={fold.bodyId}
            aria-labelledby={`${fold.bodyId}-title`}
            onClick={fold.toggle}
            className="absolute inset-0 rounded-control-sm outline-none after:absolute after:inset-x-0 after:-inset-y-3 focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          <span
            id={`${fold.bodyId}-title`}
            className="pointer-events-none relative min-w-0 [&_a]:pointer-events-auto"
          >
            {children}
          </span>
          <ChevronDown
            aria-hidden
            data-state={fold.folded ? "closed" : "open"}
            className="transition-motion pointer-events-none relative size-4 shrink-0 data-[state=open]:rotate-180"
          />
        </div>
      ) : (
        children
      )}
    </div>
  );
}

function AlertDescription({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  const fold = React.useContext(AlertFoldContext);
  return (
    <div
      data-slot="alert-description"
      id={fold?.bodyId}
      inert={fold?.folded}
      data-state={fold ? (fold.folded ? "closed" : "open") : undefined}
      className={cn(
        "min-w-0 text-sm leading-relaxed text-pretty [overflow-wrap:anywhere] [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
        // The body keeps its place in the flow and opens on the 0fr to 1fr
        // grid the filter panel uses, so it needs no measured height and
        // nothing below it jumps. Folded, it leaves the tab order and the
        // accessibility tree rather than merely being clipped.
        fold && "transition-disclosure grid",
        fold && (fold.folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"),
        className,
      )}
      {...props}
    >
      {fold ? <div className="overflow-hidden">{children}</div> : children}
    </div>
  );
}

// Sits at the end of the row on a banner and in the top right of a notice.
function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-action"
      className={cn(
        "absolute top-2 right-2 group-data-[layout=banner]/alert:static group-data-[layout=banner]/alert:ml-auto",
        className,
      )}
      {...props}
    />
  );
}

// The notices a record carries over all its tabs, read as one strip: each
// a slim row inside one border, divided by hairlines, so two notices cost a
// little over the height of one rather than two boxes and the gap between.
// Notices that draw nothing leave no strip behind.
function AlertStack({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-slot="alert-stack"
      className="overflow-hidden rounded-lg border border-border empty:hidden [&>[data-slot=alert]]:rounded-none [&>[data-slot=alert]]:border-0 [&>[data-slot=alert]]:py-2.5 [&>[data-slot=alert]+[data-slot=alert]]:border-t [&>[data-slot=alert]+[data-slot=alert]]:border-border"
    >
      {children}
    </div>
  );
}

export { Alert, AlertStack, AlertTitle, AlertDescription, AlertAction };
