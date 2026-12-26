import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { faqGraph, siteGraph, trailGraph } from "@/components/site/json-ld";

import robots from "../app/robots";
import sitemap from "../app/sitemap";
import { pageMetadata, siteRobots } from "./page-metadata";
import { PAGES, type SitePath, siteUrl, STAND_IN_CONTACT } from "./site";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const app = path.join(import.meta.dirname, "../app");
const folder = (page: string) =>
  path.join(app, page.startsWith("/app/") ? "(owner)" : "(site)", page);
const pages = Object.keys(PAGES) as SitePath[];

describe("every public page", () => {
  it.each(pages)("%s has its own words, address and share cards", (page) => {
    const source = readFileSync(path.join(folder(page), "page.tsx"), "utf8");
    expect(source).toContain(`pageMetadata("${page}")`);
    for (const card of ["opengraph-image.tsx", "twitter-image.tsx"])
      expect(existsSync(path.join(folder(page), card))).toBe(true);
    const found = pageMetadata(page);
    expect(found.alternates?.canonical).toBe(page);
    expect(String(found.description).length).toBeGreaterThan(30);
    expect(String(found.description).length).toBeLessThan(170);
  });

  it("says something different from the others", () => {
    const said = pages.map((page) => PAGES[page].description);
    expect(new Set(said).size).toBe(said.length);
  });
});

describe("what search engines are told", () => {
  it("lists every public page, by its whole address", () => {
    expect(sitemap().map(({ url }) => url)).toEqual(
      pages.map((page) => `${siteUrl}${page === "/" ? "" : page}`),
    );
  });

  it("keeps a business's pages, the console and payment links out", () => {
    const { rules, sitemap: at } = robots();
    expect(at).toBe(`${siteUrl}/sitemap.xml`);
    for (const kept of ["/app/", "/console", "/pay/", "/r/", "/api/"])
      expect(JSON.stringify(rules)).toContain(`"${kept}"`);
  });

  it("keeps the site out of search while its contact details are stand-ins", async () => {
    const answer = (contact: null | object) =>
      vi.stubGlobal("fetch", () =>
        Promise.resolve(Response.json({ contact, plans: [] })),
      );
    answer(null);
    expect(await siteRobots()).toMatchObject({ index: false });
    answer(STAND_IN_CONTACT);
    expect(await siteRobots()).toMatchObject({ index: true });
    vi.unstubAllGlobals();
    expect(JSON.stringify(siteGraph(null))).not.toContain("ContactPoint");
    expect(JSON.stringify(siteGraph(STAND_IN_CONTACT))).toContain(
      STAND_IN_CONTACT.phone,
    );
  });

  it("gives the questions and the way back to them as data", () => {
    expect(faqGraph(null).mainEntity.length).toBeGreaterThan(3);
    expect(trailGraph("/faq").itemListElement).toHaveLength(2);
  });
});
