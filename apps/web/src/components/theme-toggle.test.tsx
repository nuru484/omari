import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { ThemeToggle } from "./theme-toggle";

describe("ThemeToggle", () => {
  it("switches between light and dark", () => {
    render(
      <ThemeProvider attribute="class" defaultTheme="light">
        <TooltipProvider>
          <ThemeToggle />
        </TooltipProvider>
      </ThemeProvider>,
    );
    const html = document.documentElement;
    const toggle = screen.getByRole("button", { name: "Switch light or dark" });
    expect(html.classList.contains("dark")).toBe(false);
    fireEvent.click(toggle);
    expect(html.classList.contains("dark")).toBe(true);
    fireEvent.click(toggle);
    expect(html.classList.contains("dark")).toBe(false);
  });
});
