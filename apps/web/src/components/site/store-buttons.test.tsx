import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("links to a store only once the app is there", async () => {
  vi.stubEnv("PLAY_STORE_URL", "https://play.google.com/store/apps/details");
  vi.stubEnv("APP_STORE_URL", "");
  const { StoreButtons } = await import("./store-buttons");
  render(<StoreButtons />);
  const [link, ...others] = screen.getAllByRole("link");
  expect(link?.getAttribute("href")).toBe(
    "https://play.google.com/store/apps/details",
  );
  expect(link?.textContent).toBe("Get it on Google Play");
  expect(others).toEqual([]);
  expect(screen.getByText("App Store").parentElement?.textContent).toBe(
    "Coming soon on App Store",
  );
});
