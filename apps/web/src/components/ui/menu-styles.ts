// One set of tokens for every popup that lists choices: the dropdown menu,
// the select, the combobox popover and the command list. Each primitive
// composes these so the trigger, popup and rows look and move the same
// wherever a user opens a list.

// Trigger: the closed control. Matches the input height, radius and border.
// The compact size keys off data-size, whose attribute selector outranks
// the breakpoint rules whatever order they land in.
export const menuTriggerClass =
  "flex h-(--control-height) w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-control border border-border-strong bg-card px-3.5 text-left text-[max(0.9375rem,15px)] transition-colors outline-none select-none hover:border-faint-foreground focus-visible:border-primary disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-faint-foreground aria-invalid:border-destructive data-[size=sm]:h-[30px] data-[size=sm]:rounded-control-sm data-[size=sm]:px-2.5 data-[size=sm]:text-[0.78125rem] md:px-3 md:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

// The value shown inside a trigger: one line that ends in an ellipsis,
// never a second row inside the control.
export const menuTriggerValueClass = "min-w-0 flex-1 truncate";

// A trigger with nothing chosen reads as a hint, in the same ink a real
// placeholder gets.
export const menuTriggerPlaceholderClass = "font-normal text-placeholder";

// The same ink applied through the select's own placeholder state. Written
// out in full because a prefix assembled at runtime is never scanned.
export const menuTriggerPlaceholderStateClass =
  "data-placeholder:font-normal data-placeholder:text-placeholder";

// Popup: the panel itself. It separates from the page with a hairline edge
// and the smallest lift, not a drop shadow, so an open menu reads as a raised
// sheet of paper rather than a cloud over the screen. Width follows the
// anchor exactly, capped only by the screen: a list is never narrower than
// the control it opens from, which is what made it read as opening to the
// side of a full-width control instead of below it. It arrives and leaves
// on the shared duration and curves.
export const menuPopupClass =
  "z-50 max-h-(--available-height) w-(--anchor-width) max-w-[92vw] min-w-32 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-popup ring-1 ring-popup-edge duration-(--motion-fast) ease-(--motion-ease) outline-none data-closed:ease-(--motion-ease-exit) data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95";

// What a list holds decides how wide it opens, and the primitive holds that
// rule so no call site decides it again. `fixed` is short words that are
// mostly the same everywhere: an enum, a status, a year, a currency code. Its
// list is the width of its control, and grows past that only as far as its
// own words need, so a year never opens 14rem wide and no option is cut.
// `dynamic` is a name somebody wrote, which can be long: a product, a
// customer, a person, a branch. Its list follows its control and keeps a
// floor wide enough to read a name before it is cut. A dropdown that does not
// say is read as `dynamic`.
export type OptionKind = "fixed" | "dynamic";

export const menuPopupWidthClass: Record<OptionKind, string> = {
  fixed: "w-max min-w-(--anchor-width)",
  dynamic: "min-w-56",
};

// Row: one choice. 36px tall for a mouse, a full touch target on a phone.
// Highlight is applied by the primitive's own state attribute (focus for
// menus and selects, data-selected for command).
export const menuItemClass =
  "relative flex min-h-8 cursor-pointer items-center gap-2.5 rounded-control-sm px-2.5 py-1.5 text-[0.84375rem] outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 md:min-h-7 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

// The text inside a row. One visual line ending in an ellipsis, with a
// min-content of about a character, so a name of unknown length neither
// sets the height of the row nor widens the popup behind it.
export const menuItemTextClass =
  "line-clamp-1 min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-normal";

export const menuItemFocusClass =
  "focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground";

export const menuItemSelectedClass =
  "data-selected:bg-accent data-selected:text-accent-foreground data-selected:*:[svg]:text-accent-foreground";

// Rows that reserve room on the right for a check mark.
export const menuItemWithIndicatorClass = "pr-8";

export const menuIndicatorClass =
  "pointer-events-none absolute right-2 flex size-4 items-center justify-center";

// A heading over a whole list.
export const menuLabelClass =
  "px-2.5 py-1.5 text-xs font-medium text-muted-foreground";

// The label over one group of rows inside a list.
export const menuGroupLabelClass = "type-eyebrow px-2.5 py-1.5";

export const menuSeparatorClass = "-mx-1 my-1 h-px bg-border";
