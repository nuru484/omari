import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { type Period, PeriodChip } from "./period-chip";
import { SelectField } from "./select-field";

function Chip({ onChange }: { onChange: (period: Period) => void }) {
  const [value, setValue] = useState({ from: "2026-12-10", to: "2026-12-14" });
  return (
    <PeriodChip
      max="2026-12-25"
      presets={[{ from: "2026-12-25", label: "Today", to: "2026-12-25" }]}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe("the app's own pickers", () => {
  it("shows the first choice for a value that is not in the list", () => {
    render(
      <SelectField aria-label="Branch" value="gone" onChange={vi.fn()}>
        <option value="">All branches</option>
        <option value="a">Makola</option>
      </SelectField>,
    );
    expect(
      screen.getByRole("combobox", { name: "Branch" }).textContent,
    ).toMatch(/^All branches/);
  });

  it("makes a period of two days, pressed in either order", () => {
    const onChange = vi.fn();
    render(<Chip onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Dates/ }));
    fireEvent.click(screen.getByRole("button", { name: /December 18th/ }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /December 3rd/ }));
    expect(onChange).toHaveBeenLastCalledWith({
      from: "2026-12-03",
      to: "2026-12-18",
    });
  });

  it("steps back by the length of the period", () => {
    const onChange = vi.fn();
    render(<Chip onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "The dates before" }));
    expect(onChange).toHaveBeenLastCalledWith({
      from: "2026-12-05",
      to: "2026-12-09",
    });
  });
});
