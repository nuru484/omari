"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
/** How long a press waits for Cloudflare before it goes without a token. */
const PATIENCE_MS = 10_000;

interface Turnstile {
  remove: (id: string) => void;
  render: (
    element: HTMLElement,
    options: {
      appearance: "interaction-only";
      callback: (token: string) => void;
      "expired-callback": () => void;
      sitekey: string;
      size: "flexible";
    },
  ) => string;
  reset: (id: string) => void;
}
const turnstile = () =>
  (window as { turnstile?: Turnstile } & Window).turnstile;

/** What a form asks before it sends: who is there. */
export class Human {
  /** Asks Cloudflare for the next token: each is good for one try. */
  #renew: (() => void) | undefined;
  /** What is in the field nobody can see. */
  #trap: (() => string) | undefined;
  #token: string | undefined;
  #waiting: ((token: string | undefined) => void) | undefined;

  watch(trap: () => string) {
    this.#trap = trap;
  }

  /** The widget is there, or, with nothing, gone. */
  attach(renew?: () => void) {
    this.#renew = renew;
    if (!renew) this.#token = undefined;
  }

  arrived(token: string | undefined) {
    this.#token = token;
    if (token) this.#waiting?.(token);
  }

  /** The token to send, waited for if it is still on its way. Null: do not send at all. */
  async take(): Promise<null | string | undefined> {
    if (this.#trap?.()) return null;
    if (!SITE_KEY) return undefined;
    const token =
      this.#token ??
      (await new Promise<string | undefined>((resolve) => {
        this.#waiting = resolve;
        setTimeout(resolve, PATIENCE_MS);
      }));
    this.#token = undefined;
    this.#waiting = undefined;
    this.#renew?.();
    return token;
  }
}

export const useHuman = (): Human => useState(() => new Human())[0];

/**
 * The checks of a public form, put anywhere inside it: a field only a
 * script fills, and Cloudflare Turnstile, which shows itself only when it
 * is not sure. Without a site key there is only the field.
 */
export function HumanCheck({ human }: { human: Human }) {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState(
    () => typeof window !== "undefined" && turnstile() !== undefined,
  );
  useEffect(() => {
    human.watch(() => field.current?.value ?? "");
  }, [human]);
  useEffect(() => {
    const api = turnstile();
    if (!loaded || !SITE_KEY || !box.current || !api) return;
    const id = api.render(box.current, {
      appearance: "interaction-only",
      callback: (token) => {
        human.arrived(token);
      },
      "expired-callback": () => {
        human.arrived(undefined);
      },
      sitekey: SITE_KEY,
      size: "flexible",
    });
    human.attach(() => {
      api.reset(id);
    });
    return () => {
      human.attach();
      api.remove(id);
    };
  }, [human, loaded]);
  return (
    <>
      <div
        aria-hidden
        className="absolute -left-[9999px] size-px overflow-hidden"
      >
        <label>
          Website
          <input
            ref={field}
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
          />
        </label>
      </div>
      {SITE_KEY ? (
        <>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
            onReady={() => {
              setLoaded(turnstile() !== undefined);
            }}
          />
          <div ref={box} className="empty:hidden" />
        </>
      ) : null}
    </>
  );
}
