import * as React from "react";

// A field's character cap is a check, not a cut: the browser's own
// maxLength drops whatever a paste carries past it without a word, so the
// cap is held here instead. The field takes everything typed or pasted,
// turns red past the cap and says by how much, and the form's own rule
// refuses it on save, so the person trims it knowing what was too long.

type Value = React.InputHTMLAttributes<HTMLInputElement>["value"];

const lengthOf = (value: Value | undefined): null | number =>
  typeof value === "string"
    ? value.length
    : typeof value === "number"
      ? String(value).length
      : null;

export function useOverLimit<E extends HTMLInputElement | HTMLTextAreaElement>(
  max: number | undefined,
  value: Value | undefined,
  defaultValue: Value | undefined,
  onChange: React.ChangeEventHandler<E> | undefined,
) {
  const id = React.useId();
  const [typed, setTyped] = React.useState<null | number>(() =>
    lengthOf(defaultValue),
  );
  // A field the page holds reads its length from the page; one the browser
  // holds (a form library's ref) from what was last typed into it.
  const length = lengthOf(value) ?? typed ?? 0;
  const over = max !== undefined && max > 0 ? length - max : 0;
  const handleChange: React.ChangeEventHandler<E> = (event) => {
    if (max !== undefined) setTyped(event.currentTarget.value.length);
    onChange?.(event);
  };
  const warning =
    over > 0 ? (
      <p
        id={id}
        role="alert"
        data-slot="over-limit"
        className="mt-1 basis-full text-xs text-destructive"
      >
        {`${String(over)} ${over === 1 ? "character" : "characters"} over the ${String(max)} allowed; shorten it to save.`}
      </p>
    ) : null;
  return { handleChange, id, over: over > 0, warning };
}
