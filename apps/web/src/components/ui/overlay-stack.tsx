"use client";

import { ArrowLeft } from "lucide-react";
import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";

// One overlay on the screen at a time. A dialog,
// a sheet or a confirmation opened from inside another never sits on top
// of it: it takes its place, with a Back control that returns to it, and
// closing it closes the whole chain. Every overlay root registers here
// while it is open; the newest is shown, those under it stay open (so
// what was typed in them is kept) but are not drawn.

interface Entry {
  close: () => void;
  id: string;
}

let stack: readonly Entry[] = [];
const listeners = new Set<() => void>();
const publish = (next: readonly Entry[]) => {
  stack = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => stack;
const NONE: readonly Entry[] = [];

/** Where an overlay stands in the chain, read by its content and header. */
export interface OverlayPlace {
  /** Closes this overlay alone, returning to the one it was opened from. */
  back: () => void;
  /** Closes every overlay in the chain. */
  closeAll: () => void;
  /** Another overlay has been opened from this one and is shown instead. */
  covered: boolean;
  /** This overlay was opened from another, so it offers the way back. */
  opened: boolean;
}

const ALONE: OverlayPlace = {
  back: () => undefined,
  closeAll: () => undefined,
  covered: false,
  opened: false,
};

const OverlayPlaceContext = createContext<OverlayPlace>(ALONE);
export const OverlayPlaceProvider = OverlayPlaceContext.Provider;
export const useOverlayPlace = (): OverlayPlace =>
  useContext(OverlayPlaceContext);

/**
 * Registers an overlay root while it is open and says where it stands. The
 * actions ref is the primitive's own, whose `close` runs the root's
 * closing as a dismissal would.
 */
export function useOverlayChain(
  open: boolean,
  actions: RefObject<null | { close: () => void }>,
): OverlayPlace {
  const id = useId();
  useEffect(() => {
    if (!open) return;
    publish([...stack, { close: () => actions.current?.close(), id }]);
    return () => {
      publish(stack.filter((entry) => entry.id !== id));
    };
  }, [actions, id, open]);
  const entries = useSyncExternalStore(subscribe, read, () => NONE);
  const at = entries.findIndex((entry) => entry.id === id);
  if (at < 0) return ALONE;
  return {
    back: () => actions.current?.close(),
    closeAll: () => {
      for (const entry of [...stack].reverse()) entry.close();
    },
    covered: at < entries.length - 1,
    opened: at > 0,
  };
}

interface ChainableRootProps {
  actionsRef?: RefObject<null | { close: () => void }> | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, details: never) => void) | undefined;
  open?: boolean | undefined;
}

/**
 * The props a primitive root takes to join the chain, and the place it
 * holds there. The root keeps its own open state where the caller does not
 * control it, so an overlay opened by its own trigger joins as well.
 */
export function useChainedRoot<P extends ChainableRootProps>(
  props: P,
  stackable: boolean,
): { place: OverlayPlace; rootProps: P } {
  const own = useRef<null | { close: () => void }>(null);
  const actions = props.actionsRef ?? own;
  const [innerOpen, setInnerOpen] = useState(props.defaultOpen ?? false);
  const open = props.open ?? innerOpen;
  const place = useOverlayChain(open && stackable, actions);
  const onOpenChange = props.onOpenChange;
  return {
    place,
    rootProps: {
      ...props,
      actionsRef: actions,
      onOpenChange: (next: boolean, details: never) => {
        setInnerOpen(next);
        onOpenChange?.(next, details);
      },
    },
  };
}

/**
 * The way back to the overlay this one was opened from, drawn at the head
 * of its header; nothing where it was opened from the page.
 */
export function OverlayBack() {
  const place = useOverlayPlace();
  if (!place.opened) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={place.back}
      className="-ml-2 w-fit text-muted-foreground"
    >
      <ArrowLeft aria-hidden data-icon="inline-start" />
      Back
    </Button>
  );
}
