"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";

import { cn } from "@/lib/utils";
import { Button, ButtonScale } from "@/components/ui/button";
import { revealOnFocus, useKeyboardInset } from "@/hooks/use-keyboard-inset";
import {
  overlayWidthClass,
  type OverlaySize,
} from "@/components/ui/overlay-styles";
import { XIcon } from "lucide-react";
import {
  OverlayBack,
  OverlayPlaceProvider,
  useChainedRoot,
  useOverlayPlace,
} from "@/components/ui/overlay-stack";

// Joins the chain of overlays (overlay-stack.tsx): one opened from inside
// another takes its place rather than sitting on top of it. An overlay that
// is the page's own furniture, such as the phone's navigation, stays out.
function Sheet({
  stackable = true,
  ...props
}: SheetPrimitive.Root.Props & { stackable?: boolean }) {
  const { place, rootProps } = useChainedRoot(props, stackable);
  return (
    <OverlayPlaceProvider value={place}>
      <SheetPrimitive.Root data-slot="sheet" {...rootProps} />
    </OverlayPlaceProvider>
  );
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ children, ...props }: SheetPrimitive.Portal.Props) {
  return (
    <SheetPrimitive.Portal data-slot="sheet-portal" {...props}>
      <ButtonScale scale="page">{children}</ButtonScale>
    </SheetPrimitive.Portal>
  );
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/10 transition-opacity duration-(--motion-standard) ease-(--motion-ease) data-ending-style:opacity-0 data-ending-style:ease-(--motion-ease-exit) data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs",
        className,
      )}
      {...props}
    />
  );
}

// A drawer is 480 or 640 wide, so the list it was opened from stays in
// context behind it. On a phone every overlay comes in from the bottom
// instead, at whatever height its content needs.
function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  size = "sm",
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;
  size?: OverlaySize;
}) {
  // The on-screen keyboard shortens the sheet rather than covering it, and
  // the control being typed in is scrolled clear of the keys.
  const keyboard = useKeyboardInset();
  // Covered by an overlay opened from it: kept open, not drawn.
  const place = useOverlayPlace();
  const keyboardStyle =
    keyboard > 0
      ? { bottom: keyboard, maxHeight: `calc(100dvh - ${String(keyboard)}px)` }
      : undefined;
  return (
    <SheetPortal>
      {/* One backdrop under the whole chain: the first overlay's stays
          while it is covered, and one opened from it draws none of its own,
          so the page behind keeps its blur through the change. */}
      <SheetOverlay className={place.opened ? "hidden" : undefined} />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-covered={place.covered ? "" : undefined}
        data-side={side}
        data-keyboard={keyboard > 0 ? "" : undefined}
        style={keyboardStyle}
        onFocusCapture={revealOnFocus}
        className={cn(
          "fixed z-50 flex max-h-dvh flex-col gap-4 overflow-x-hidden overflow-y-auto overscroll-contain bg-popover bg-clip-padding text-sm text-popover-foreground shadow-floating transition duration-(--motion-standard) ease-(--motion-ease) data-ending-style:opacity-0 data-ending-style:ease-(--motion-ease-exit) data-starting-style:opacity-0 data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=bottom]:data-ending-style:translate-y-[2.5rem] data-[side=bottom]:data-starting-style:translate-y-[2.5rem] data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:border-l data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] [&_fieldset]:min-w-0 [&>*]:min-w-0",
          side === "left" || side === "right" ? overlayWidthClass[size] : null,
          // A bottom sheet is a phone's surface and its own scroller. The
          // product styles its scrollbars, and a styled scrollbar is never
          // an overlay one, so a sheet long enough to scroll grew a 10px
          // track down its right side that a shorter one did not have: the
          // same drawer, two widths inside. It scrolls under the thumb and
          // draws no track, so what it holds is never pushed off centre.
          "data-[side=bottom]:no-scrollbar",
          className,
          // Covered by one opened from it: faded out and out of reach, but
          // kept, so it fades back as it was. One opened from another fades
          // in where it stood rather than zooming.
          "transition-[opacity,visibility] duration-(--motion-standard) ease-(--motion-ease) data-covered:pointer-events-none data-covered:invisible data-covered:opacity-0",
          place.opened && "data-open:zoom-in-100 data-closed:zoom-out-100",
        )}
        {...props}
      >
        {children}
        {showCloseButton &&
          (place.opened ? (
            <Button
              tooltip="Close"
              variant="ghost"
              className="absolute top-3 right-3"
              size="icon-sm"
              onClick={place.closeAll}
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </Button>
          ) : (
            <SheetPrimitive.Close
              data-slot="sheet-close"
              render={
                <Button
                  tooltip="Close"
                  variant="ghost"
                  className="absolute top-3 right-3"
                  size="icon-sm"
                />
              }
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </SheetPrimitive.Close>
          ))}
      </SheetPrimitive.Popup>
    </SheetPortal>
  );
}

function SheetHeader({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-0.5 p-4", className)}
      {...props}
    >
      <OverlayBack />
      {children}
    </div>
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  );
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "max-w-full min-w-0 font-heading text-base font-medium [overflow-wrap:anywhere] text-foreground",
        className,
      )}
      {...props}
    />
  );
}

// One line at the sheet's width, the rule for every description: the
// sentence rides on title so a pointer can still read it in full where the
// line clamp cuts it.
function SheetDescription({
  className,
  children,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn(
        "max-w-full min-w-0 text-sm [overflow-wrap:anywhere] whitespace-normal text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </SheetPrimitive.Description>
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
