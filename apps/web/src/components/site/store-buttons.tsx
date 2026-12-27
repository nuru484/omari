import { faApple, faGooglePlay } from "@fortawesome/free-brands-svg-icons";

import { site } from "@/lib/site";

import { Fa } from "./icons";

/** The Play mark's four pieces, in the order its path draws them. */
const PLAY_COLOURS = ["#ea4335", "#4285f4", "#fbbc04", "#34a853"];

function PlayMark() {
  const [width, height, , , path] = faGooglePlay.icon;
  const pieces = (typeof path === "string" ? path : path.join(" "))
    .split(/(?=M)/)
    .filter(Boolean);
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      className="size-6.5"
    >
      {pieces.map((piece, index) => (
        <path key={piece} d={piece} fill={PLAY_COLOURS[index]} />
      ))}
    </svg>
  );
}

const STORES = [
  {
    ask: "Get it on",
    href: site.playStoreUrl,
    mark: <PlayMark />,
    name: "Google Play",
  },
  {
    ask: "Download on the",
    href: site.appStoreUrl,
    mark: <Fa icon={faApple} className="text-[1.875rem]" />,
    name: "App Store",
  },
];

/**
 * The two stores the phone app is for. Until a store's address is set
 * (`PLAY_STORE_URL`, `APP_STORE_URL`) its button says the app is on its way
 * and leads nowhere: nobody is sent to a page that is not there.
 */
export function StoreButtons({ className = "" }: { className?: string }) {
  return (
    <ul
      aria-label="The phone app"
      className={`flex flex-wrap gap-3 ${className}`}
    >
      {STORES.map(({ ask, href, mark, name }) => {
        const look =
          "flex h-14 w-44 items-center gap-2.5 rounded-lg border border-white/40 bg-black px-3 text-white";
        const face = (
          <>
            <span className="grid w-7 shrink-0 place-items-center">{mark}</span>
            <span className="grid text-left leading-none">
              <span className="text-[0.6875rem]">
                {href ? ask : "Coming soon on"}{" "}
              </span>
              <span className="mt-1 text-lg leading-none font-semibold whitespace-nowrap">
                {name}
              </span>
            </span>
          </>
        );
        return (
          <li key={name}>
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener"
                className={`${look} transition hover:border-white`}
              >
                {face}
              </a>
            ) : (
              <span className={look}>{face}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
