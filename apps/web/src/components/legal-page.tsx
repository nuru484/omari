import type { LegalKind } from "@omari/core";

import Link from "next/link";

import { readLegal } from "@/lib/legal-api";

import { LegalText } from "./legal-text";
import { Cover } from "./site/site-shell";

const TITLES: Record<LegalKind, string> = {
  PRIVACY: "Privacy notice",
  TERMS: "Terms",
};

const published = (iso: string) =>
  new Intl.DateTimeFormat("en-GH", {
    dateStyle: "long",
    timeZone: "Africa/Accra",
  }).format(new Date(iso));

/**
 * A public legal page (UI-SPEC 2.8, items 60 and 61): the version in force,
 * its name and date, and nothing else. Server-rendered so it reads on a
 * slow phone and for a store reviewer with scripts off.
 */
export async function LegalPage({ kind }: { kind: LegalKind }) {
  const document = await readLegal(kind);
  const other: LegalKind = kind === "TERMS" ? "PRIVACY" : "TERMS";
  return (
    <>
      <Cover
        path={kind === "TERMS" ? "/terms" : "/privacy"}
        title={TITLES[kind]}
      />
      <div className="site-wrap pt-12 lg:pt-20">
        <div className="mx-auto max-w-4xl rounded-[10px_10px_40px_10px] bg-white px-6 py-10 sm:px-15 sm:py-15">
          {document ? (
            <>
              <p className="type-help mt-1">
                Version {document.version}, published{" "}
                {published(document.publishedAt)}.
              </p>
              <div className="mt-6">
                <LegalText body={document.body} />
              </div>
            </>
          ) : (
            <p className="type-body mt-6">
              This is being prepared and is not published yet.
            </p>
          )}
          <p className="type-help mt-10 border-t pt-4">
            <Link
              href={`/${other.toLowerCase()}`}
              className="underline underline-offset-4"
            >
              {TITLES[other]}
            </Link>
          </p>
        </div>
      </div>
    </>
  );
}
