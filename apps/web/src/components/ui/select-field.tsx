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

/** A field is a line to write on: what the dropdowns and dates share. */
export const LINE_FIELD =
  "h-(--control-height) w-full min-w-0 rounded-none border-0 border-b border-border-strong bg-transparent px-0.5 text-base text-foreground transition-colors outline-none hover:border-faint-foreground focus-visible:border-primary-strong focus-visible:shadow-[0_1px_0_0_var(--primary-strong)] disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:text-faint-foreground aria-expanded:border-primary-strong aria-expanded:shadow-[0_1px_0_0_var(--primary-strong)] aria-invalid:border-destructive data-placeholder:text-foreground md:px-0.5 md:text-sm";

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
