"use client";

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import Link from "next/link";
import {
  ArrowLeftRight,
  Ban,
  ListChecks,
  Play,
  Plus,
  Send,
  Upload,
} from "lucide-react";
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useInsideTooltipTrigger,
} from "@/components/ui/tooltip";
import { nodeText } from "@/lib/node-text";
import { cn } from "@/lib/utils";

// The control tokens: --control-height is 38px at every width, because a
// phone control is the height a desktop control is, and type-control is
// 14px on a phone and 13.5px from the tablet up at weight 500. A phone
// spends less of its width on the padding either side of a label.
//
// Pressing a button settles it a pixel down. A control that sits inside
// another one is marked `data-anchored` and stays put: the nudge writes the
// same custom property its wrapper would need for an offset, and a control
// that moves under a held pointer never receives the release.
//
// On a touch screen every button's target reaches 44px square from its
// centre through a pseudo-element, so a 30px control in a row keeps the
// height a desktop draws and still takes a thumb.
const TOUCH_TARGET =
  "relative pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 pointer-coarse:after:-translate-x-1/2 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']";

const buttonVariants = cva(
  [
    TOUCH_TARGET,
    "max-sm:in-data-[slot=form-action-footer]:h-auto max-sm:in-data-[slot=form-action-footer]:min-h-10 group/button type-control tracking-[0.02em] uppercase inline-flex shrink-0 cursor-pointer items-center justify-center border border-transparent bg-clip-padding whitespace-nowrap no-underline transition-surface outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-hover focus-visible:outline-solid active:not-aria-[haspopup]:not-data-anchored:translate-y-px disabled:cursor-not-allowed disabled:text-faint-foreground aria-busy:cursor-progress aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground shadow-(--shadow-raised) hover:border-primary-hover hover:bg-primary-hover hover:text-primary-hover-foreground disabled:text-primary-foreground disabled:opacity-60",
        outline:
          "bg-transparent text-primary-strong hover:bg-primary-tint aria-expanded:bg-primary-tint disabled:bg-transparent",
        secondary:
          "bg-transparent text-primary-strong hover:bg-primary-tint aria-expanded:bg-primary-tint disabled:bg-transparent",
        ghost:
          "hover:bg-muted aria-expanded:bg-muted disabled:border-transparent disabled:bg-transparent",
        destructive:
          "border-destructive bg-destructive text-destructive-foreground hover:border-[color-mix(in_oklch,var(--destructive),var(--foreground)_12%)] hover:bg-[color-mix(in_oklch,var(--destructive),var(--foreground)_12%)] disabled:text-destructive-foreground disabled:opacity-60",
        "destructive-outline":
          "bg-transparent text-destructive hover:bg-destructive-tint disabled:bg-transparent",
        link: "tracking-normal text-primary-strong normal-case underline-offset-4 hover:underline",
        // A link's shape in the destructive ink, for an action that takes
        // something away and is drawn beside a link: colour says intent, so
        // it never borrows the blue of a way to somewhere.
        "destructive-link":
          "tracking-normal text-destructive normal-case underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-(--control-height) gap-1.5 rounded-control px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 sm:gap-2 sm:px-4 sm:has-data-[icon=inline-end]:pr-3.5 sm:has-data-[icon=inline-start]:pl-3.5",
        xs: "h-6 gap-1 rounded-control-sm px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[30px] gap-1.5 rounded-control-sm px-2.5 text-[0.78125rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        // A link drawn in a line of prose: the line's own height, no padding,
        // so it reads as the words around it do.
        inline:
          "h-auto gap-1.5 rounded-control-sm p-0 text-[0.78125rem] [&_svg:not([class*='size-'])]:size-3.5",
        icon: "size-(--control-height) rounded-control",
        "icon-xs":
          "size-6 rounded-control-sm in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-[30px] rounded-control-sm in-data-[slot=button-group]:rounded-lg",
      },
    },
    // A link starts where its words start, whatever its size, so it lines
    // up with the text above and beside it.
    compoundVariants: [
      {
        variant: ["link", "destructive-link"],
        className:
          "px-0 has-data-[icon=inline-end]:pr-0 has-data-[icon=inline-start]:pl-0 sm:px-0 sm:has-data-[icon=inline-end]:pr-0 sm:has-data-[icon=inline-start]:pl-0",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

// The scale a container declares for the buttons that stand in it. A page's
// header, a toolbar, a dialog and a register's own empty state are the page
// scale; a section's heading row and a compact empty state inside a record
// are the section scale. A button that names no size takes its container's,
// so a call site never chooses one for a labelled control. The two scales
// draw one size: a list's search, filters and
// buttons read the same in a section's heading as in a register's toolbar,
// so no screen shows the same controls at two sizes.
export type ControlScale = "page" | "section";

const SCALE_SIZE: Record<ControlScale, ButtonSize> = {
  page: "default",
  section: "default",
};

const ButtonScaleContext = createContext<ControlScale>("page");

// Whether the controls stand on a heading's row (a page's, a section's, a
// tab's), where an actions menu matches the button beside it in height.
// Every scale sets it afresh, so a dialog opened from a heading resets it.
const InHeadingContext = createContext(false);

// The row of buttons here drawing a glyph in place of their words, each
// entered under its name. Every scale sets it afresh, so what a button opens
// keeps its words.
interface IconRow {
  names: ReadonlyMap<string, string>;
  enter: (id: string, name: string) => () => void;
}

const AsIconContext = createContext<IconRow | null>(null);

function ButtonScale({
  scale,
  heading = false,
  children,
}: {
  scale: ControlScale;
  heading?: boolean;
  children: ReactNode;
}) {
  return (
    <ButtonScaleContext.Provider value={scale}>
      <InHeadingContext.Provider value={heading}>
        <AsIconContext.Provider value={null}>{children}</AsIconContext.Provider>
      </InHeadingContext.Provider>
    </ButtonScaleContext.Provider>
  );
}

/**
 * Buttons on a row with no room for their words: each draws the icon it leads
 * with, or the plus of an action that adds something, and its words name it.
 * Two glyphs side by side cannot be told apart, so the one of several with the
 * fewest words keeps them.
 */
function ButtonsAsIcons({ children }: { children: ReactNode }) {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const enter = useCallback((id: string, name: string) => {
    setNames((held) => new Map(held).set(id, name));
    return () => {
      setNames((held) => {
        const next = new Map(held);
        next.delete(id);
        return next;
      });
    };
  }, []);
  const row = useMemo(() => ({ enter, names }), [enter, names]);
  return (
    <AsIconContext.Provider value={row}>{children}</AsIconContext.Provider>
  );
}

function leadingIcon(children: ReactNode): ReactNode {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode; "data-icon"?: string }>(child))
      continue;
    if (child.props["data-icon"] === "inline-start") return child;
    if (child.type === Fragment) {
      const inside = leadingIcon(child.props.children);
      if (inside) return inside;
    }
  }
  return null;
}

// The words a button says, without what a short form says only for the eye
// (a phone's "Task" beside the sr-only "New task").
function spokenText(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) => {
      if (
        !isValidElement<{ children?: ReactNode; "aria-hidden"?: unknown }>(
          child,
        )
      )
        return nodeText(child);
      if (child.props["aria-hidden"]) return "";
      return spokenText(child.props.children);
    })
    .join("")
    .trim();
}

// An action that adds nothing says so by its first word, where it has no icon
// of its own to draw; anything else is the plus.
const VERB_GLYPHS: Readonly<Record<string, ReactNode>> = {
  Import: <Upload aria-hidden />,
  Move: <ArrowLeftRight aria-hidden />,
  Review: <ListChecks aria-hidden />,
  Send: <Send aria-hidden />,
  Start: <Play aria-hidden />,
  Stop: <Ban aria-hidden />,
  Transfer: <ArrowLeftRight aria-hidden />,
};

function useAsIcon(children: ReactNode, label: string | undefined) {
  const row = useContext(AsIconContext);
  const id = useId();
  const name = row ? (label ?? spokenText(children)) : "";
  const enter = row?.enter;
  useLayoutEffect(() => enter?.(id, name), [enter, id, name]);
  if (!row) return null;
  const others = [...row.names].filter(([other]) => other !== id);
  const fewestWords =
    others.length > 0 &&
    others.every(
      ([other, words]) =>
        name.length < words.length ||
        (name.length === words.length && id < other),
    );
  if (fewestWords) return null;
  const glyph = leadingIcon(children) ??
    VERB_GLYPHS[name.split(" ")[0] ?? ""] ?? <Plus aria-hidden />;
  return { glyph, name };
}

function useInHeading(): boolean {
  return useContext(InHeadingContext);
}

function useButtonSize(size: ButtonSize | null | undefined): ButtonSize {
  const scale = useContext(ButtonScaleContext);
  return size ?? SCALE_SIZE[scale];
}

// A button drawn as an icon alone names itself in a tooltip on hover, so a
// desktop reader never has to guess at a glyph. The tooltip is the word the
// button would carry if it had words ("Actions", "Remove", "Next page"),
// never the fuller accessible name a screen reader hears, and three words at
// most. A button already inside
// a tooltip's trigger keeps the one it has.
function useIconTooltip(size: ButtonSize, tooltip: string | undefined) {
  const inside = useInsideTooltipTrigger();
  return size.startsWith("icon") && tooltip && !inside ? tooltip : null;
}

interface TooltipProp {
  // The icon button's name in a word or three, shown on hover.
  tooltip?: string;
}

function IconTooltip({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Button({
  className,
  variant = "default",
  size,
  tooltip,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants> & TooltipProp) {
  const icon = useAsIcon(props.children, props["aria-label"]);
  const resolved = useButtonSize(icon ? "icon" : size);
  const tip = useIconTooltip(resolved, icon?.name ?? tooltip);
  const element = (
    <ButtonPrimitive
      data-slot="button"
      data-size={resolved}
      className={cn(buttonVariants({ variant, size: resolved, className }))}
      {...props}
      {...(icon ? { "aria-label": icon.name, children: icon.glyph } : {})}
    />
  );
  return tip ? <IconTooltip label={tip}>{element}</IconTooltip> : element;
}

// A navigation styled as a button stays a real link: assistive technology
// announces it as one and the browser gives it link behaviour (open in a
// new tab, copy address). Rendering a Button as a Link would expose it
// with the button role instead.
function ButtonLink({
  className,
  variant = "default",
  size,
  tooltip,
  ...props
}: ComponentProps<typeof Link> &
  VariantProps<typeof buttonVariants> &
  TooltipProp) {
  const icon = useAsIcon(props.children, props["aria-label"]);
  const resolved = useButtonSize(icon ? "icon" : size);
  const tip = useIconTooltip(resolved, icon?.name ?? tooltip);
  const element = (
    <Link
      data-slot="button"
      data-size={resolved}
      className={cn(buttonVariants({ variant, size: resolved, className }))}
      {...props}
      {...(icon ? { "aria-label": icon.name, children: icon.glyph } : {})}
    />
  );
  return tip ? <IconTooltip label={tip}>{element}</IconTooltip> : element;
}

export {
  Button,
  ButtonLink,
  ButtonScale,
  ButtonsAsIcons,
  useInHeading,
  buttonVariants,
};
