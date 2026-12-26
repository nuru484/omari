"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";

import { cn } from "@/lib/utils";

// Base UI writes the orientation as `data-orientation`, so every variant that
// reads it names the attribute in full: a bare `data-horizontal` matches
// nothing, and a rule written that way is a rule that never fires.
function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

// The tab row: labels at their own width with the tab in force marked by the
// indicator. A primary strip draws it as a rule under the label; a strip one
// level down reshapes it (`indicatorClassName`) into the raised face of the
// tab in force. It is drawn here, inside the list, so every strip carries it
// without a call site asking.
function TabsList({
  children,
  className,
  indicatorClassName,
  ...props
}: TabsPrimitive.List.Props & { indicatorClassName?: string | undefined }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        "group/tabs-list relative inline-flex w-fit items-center justify-center gap-1 rounded-pill bg-muted p-1 text-muted-foreground data-[orientation=vertical]:rounded-surface",
        "h-11 data-[orientation=vertical]:h-fit data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    >
      {children}
      <TabsIndicator className={indicatorClassName} />
    </TabsPrimitive.List>
  );
}

// The rule under the tab in force. Base UI measures the active tab against
// the list and hands the figures over as custom properties, so the rule
// slides from the tab a reader left to the one they opened rather than
// blinking out of one place and into another. It takes the house duration and
// curve, which `prefers-reduced-motion` zeroes at the token, so under that
// setting the rule simply lands. It appears on hydration: Base UI's
// pre-hydration script for it carries no CSP nonce, so the policy blocks it.
function TabsIndicator({ className, ...props }: TabsPrimitive.Indicator.Props) {
  return (
    <TabsPrimitive.Indicator
      data-slot="tabs-indicator"
      className={cn(
        "pointer-events-none absolute z-0 rounded-pill bg-card",
        "inset-y-1 left-0 w-(--active-tab-width) translate-x-(--active-tab-left)",
        "data-[orientation=vertical]:top-0 data-[orientation=vertical]:right-0 data-[orientation=vertical]:left-auto data-[orientation=vertical]:h-(--active-tab-height) data-[orientation=vertical]:w-0.5 data-[orientation=vertical]:translate-x-0 data-[orientation=vertical]:translate-y-(--active-tab-top)",
        "transition-[translate,width,height] duration-(--motion-standard) ease-(--motion-ease)",
        className,
      )}
      {...props}
    />
  );
}

// A tab is its label and nothing else: muted at rest, plain foreground under
// the pointer and in force, and full height so the rule beneath it sits on
// the strip's own hairline rather than floating above it.
function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "transition-surface relative z-10 inline-flex h-full flex-none items-center justify-center gap-1.5 rounded-pill px-4 text-sm font-medium whitespace-nowrap text-muted-foreground",
        "hover:text-foreground/80 data-active:text-foreground",
        "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring",
        "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
        "data-[orientation=vertical]:w-full data-[orientation=vertical]:justify-start",
        "has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

// The body a tab opens arrives in place of the one before it, so it fades
// in on the house duration rather than flashing into the space the other
// one left. Opacity only: nothing the reader was part way through reading
// moves under the pointer.
function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn(
        "flex-1 text-sm outline-none",
        "motion-safe:animate-in motion-safe:duration-(--motion-standard) motion-safe:ease-(--motion-ease) motion-safe:fade-in-0",
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, TabsIndicator };
