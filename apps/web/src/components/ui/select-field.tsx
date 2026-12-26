"use client";

import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactNode,
} from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { nodeText } from "@/lib/node-text";
import { cn } from "@/lib/utils";

/** The box a field is written in: what the dropdowns and dates share. */
export const LINE_FIELD =
  "h-(--control-height) w-full min-w-0 rounded-control border border-border-strong bg-card px-3 text-base text-foreground transition-colors outline-none hover:border-faint-foreground focus-visible:border-foreground disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:text-faint-foreground aria-expanded:border-foreground aria-invalid:border-destructive data-placeholder:text-foreground md:text-sm";

const optionsOf = (children: ReactNode) =>
  Children.toArray(children).flatMap((child) => {
    if (!isValidElement<ComponentProps<"option">>(child)) return [];
    const label = nodeText(child.props.children);
    return [{ label, value: String(child.props.value ?? label) }];
  });

/**
 * A choice from a list, written with `<option>`s and drawn as the app's own
 * menu, never the browser's. As with the browser's, a value that is not in
 * the list shows the first choice.
 */
export function SelectField({
  children,
  className,
  onChange,
  value,
  ...props
}: Omit<ComponentProps<typeof SelectTrigger>, "onChange" | "value"> & {
  onChange: (value: string) => void;
  value: string;
}) {
  const options = optionsOf(children);
  const shown = options.find((one) => one.value === value) ?? options[0];
  return (
    <Select
      items={options}
      value={shown?.value ?? null}
      {...(props.disabled ? { disabled: true } : {})}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger className={cn(LINE_FIELD, className)} {...props}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" optionKind="fixed">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
