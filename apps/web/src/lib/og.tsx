import { BRAND_BLACK, BRAND_GOLD, LOGO } from "@omari/core";
import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og";

import { PAGES, type SitePath, siteUrl } from "./site";

export const OG_SIZE = { height: 630, width: 1200 } as const;

const face = (name: string) =>
  readFile(new URL(`../assets/fonts/${name}.ttf`, import.meta.url));

/**
 * The card a link to a page shows when it is shared, on WhatsApp and
 * elsewhere: the logo, the page's own line, and where it is. The drawing
 * library takes flex boxes and a little CSS, and no more.
 */
export async function shareCard(path: SitePath) {
  const { card, description } = PAGES[path];
  const display = await face("balsamiq-700");
  return new ImageResponse(
    <div
      style={{
        background: "#fdf9f0",
        color: BRAND_BLACK,
        display: "flex",
        fontFamily: "Balsamiq",
        height: "100%",
        width: "100%",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 40px 60px 72px",
          width: 830,
        }}
      >
        <svg viewBox={LOGO.nameBox} width={255} height={66} fillRule="evenodd">
          <path d={LOGO.gold} fill={BRAND_GOLD} />
          <path d={LOGO.arc + LOGO.word} fill={BRAND_BLACK} />
        </svg>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              fontSize: card.length > 32 ? 64 : 76,
              lineHeight: 1.15,
            }}
          >
            {card}
          </div>
          <div
            style={{
              color: "#5f5b53",
              fontSize: 25,
              lineHeight: 1.45,
              marginTop: 24,
            }}
          >
            {description}
          </div>
        </div>
        <div
          style={{
            alignSelf: "flex-start",
            background: BRAND_GOLD,
            borderRadius: "8px 8px 26px 8px",
            display: "flex",
            fontSize: 25,
            padding: "13px 30px",
          }}
        >
          {`${siteUrl.replace(/^https?:\/\//, "")}${path === "/" ? "" : path}`}
        </div>
      </div>
      <div
        style={{
          alignItems: "center",
          background: BRAND_BLACK,
          borderTopLeftRadius: 120,
          display: "flex",
          flex: 1,
          justifyContent: "center",
        }}
      >
        <svg viewBox={LOGO.iconBox} width={260} height={250} fillRule="evenodd">
          <path d={LOGO.gold} fill={BRAND_GOLD} />
          <path d={LOGO.arc} fill="#ffffff" />
        </svg>
      </div>
    </div>,
    {
      ...OG_SIZE,
      fonts: [{ data: display, name: "Balsamiq", weight: 700 }],
    },
  );
}
