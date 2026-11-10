// The one constant that keeps every anchored popup on its own axis. Base
// UI's default collision avoidance is { side: "flip", align: "shift",
// fallbackAxisSide: "end" }: when a popup's natural height fits neither
// below nor above its control, it falls back to the side, which for a long
// list inside a dialog is most of the time. The rule is that a list
// opens below or above its control and nowhere else; where neither fits, it
// shrinks into the room there is instead, which menuPopupClass's
// max-h-(--available-height) already does. fallbackAxisSide: "none" is what
// turns the fallback off without touching the side or align behaviour.
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";

export const ANCHORED_POPUP_COLLISION: NonNullable<
  PopoverPrimitive.Positioner.Props["collisionAvoidance"]
> = {
  side: "flip",
  align: "shift",
  fallbackAxisSide: "none",
};
