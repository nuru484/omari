"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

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
function Dialog({
  stackable = true,
  ...props
}: DialogPrimitive.Root.Props & { stackable?: boolean }) {
  const { place, rootProps } = useChainedRoot(props, stackable);
  return (
    <OverlayPlaceProvider value={place}>
      <DialogPrimitive.Root data-slot="dialog" {...rootProps} />
    </OverlayPlaceProvider>
  );
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ children, ...props }: DialogPrimitive.Portal.Props) {
  return (
    <DialogPrimitive.Portal data-slot="dialog-portal" {...props}>
      <ButtonScale scale="page">{children}</ButtonScale>
    </DialogPrimitive.Portal>
  );
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/10 duration-(--motion-standard) ease-(--motion-ease) supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:ease-(--motion-ease-exit) data-closed:fade-out-0",
        className,
      )}
      {...props}
    />
  );
}

// A modal is 480, 640 or 960 wide. Anything that needs more room than that
// is a page, never an overlay. On a phone it is a drawer: it comes up from
// the bottom, edge to edge, at the height its content needs.
function DialogContent({
  className,
  children,
  showCloseButton = true,
  size = "sm",
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
  size?: OverlaySize;
}) {
  // The on-screen keyboard shortens the modal rather than covering it, and
  // the control being typed in is scrolled clear of the keys.
  const keyboard = useKeyboardInset();
  // Covered by an overlay opened from it: kept open, not drawn.
  const place = useOverlayPlace();
  return (
    <DialogPortal>
      {/* One backdrop under the whole chain: the first overlay's stays
          while it is covered, and one opened from it draws none of its own,
          so the page behind keeps its blur through the change. */}
      <DialogOverlay className={place.opened ? "hidden" : undefined} />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        data-covered={place.covered ? "" : undefined}
        data-keyboard={keyboard > 0 ? "" : undefined}
        style={{ "--keyboard": `${String(keyboard)}px` } as React.CSSProperties}
        onFocusCapture={revealOnFocus}
        className={cn(
          "fixed top-[calc((100dvh-var(--keyboard))/2)] left-1/2 z-50 grid max-h-[calc(100dvh-var(--keyboard)-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-x-hidden overflow-y-auto overscroll-contain rounded-surface bg-popover p-5 text-sm text-popover-foreground shadow-floating ring-1 ring-popup-edge duration-(--motion-standard) ease-(--motion-ease) outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:ease-(--motion-ease-exit) data-closed:fade-out-0 data-closed:zoom-out-95 [&_fieldset]:min-w-0 [&>*]:min-w-0",
          overlayWidthClass[size],
          "max-sm:top-auto max-sm:bottom-(--keyboard) max-sm:left-0 max-sm:max-h-[calc(92dvh-var(--keyboard))] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:data-open:zoom-in-100 max-sm:data-open:slide-in-from-bottom max-sm:data-closed:zoom-out-100 max-sm:data-closed:slide-out-to-bottom",
          className,
          // Covered by one opened from it: faded out and out of reach, but
          // kept, so it fades back as it was. One opened from another fades
          // in where it stood rather than zooming.
          "transition-[opacity,visibility] duration-(--motion-standard) ease-(--motion-ease) data-covered:pointer-events-none data-covered:invisible data-covered:opacity-0",
          place.opened && "data-open:zoom-in-100 data-closed:zoom-out-100",
        )}
        {...props}
      >
        <div
          aria-hidden
          className="mx-auto -mt-2 h-1 w-10 rounded-full bg-border sm:hidden"
        />
        {children}
        {showCloseButton &&
          (place.opened ? (
            <Button
              tooltip="Close"
              variant="ghost"
              className="absolute top-2 right-2"
              size="icon-sm"
              onClick={place.closeAll}
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </Button>
          ) : (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              render={
                <Button
                  tooltip="Close"
                  variant="ghost"
                  className="absolute top-2 right-2"
                  size="icon-sm"
                />
              }
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          ))}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1.5", className)}
      {...props}
    >
      <OverlayBack />
      {children}
    </div>
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-5 -mb-5 flex flex-wrap items-center justify-end gap-2 rounded-b-surface border-t bg-surface-raised px-5 py-4 max-sm:*:flex-1 max-sm:*:whitespace-nowrap",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "max-w-full min-w-0 font-heading text-base leading-snug font-medium [overflow-wrap:anywhere]",
        className,
      )}
      {...props}
    />
  );
}

// One line at the dialog's width, the rule for every description: the
// sentence rides on title so a pointer can still read it in full where the
// line clamp cuts it.
function DialogDescription({
  className,
  children,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "max-w-full min-w-0 text-sm [overflow-wrap:anywhere] whitespace-normal text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </DialogPrimitive.Description>
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
