"use client";

import { SHARE_CHANNELS } from "@omari/core";
import { Check, Copy, Share2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Share: the places people send a link to, the link to copy, and the
 * device's own share sheet where the browser has one.
 */
export function ShareLink({
  link,
  name,
  words,
}: {
  link: string;
  name: string;
  /** What is said beside the link. */
  words: string;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => {
      setCopied(false);
    }, 2000);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);
  const copy = () => {
    navigator.clipboard.writeText(link).then(
      () => {
        setCopied(true);
      },
      () => {
        // Refused: the link is selected in its box, to copy by hand.
        field.current?.select();
      },
    );
  };
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <Share2 aria-hidden />
        Share
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share {name}</DialogTitle>
          <DialogDescription>{words}</DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-3 gap-x-2 gap-y-4 py-2 sm:grid-cols-5">
          {SHARE_CHANNELS.map(({ color, href, label, mark }) => (
            // A computer has nothing to send a text with.
            <li key={label} className={cn(label === "SMS" && "sm:hidden")}>
              <a
                href={href(link, words, name)}
                target="_blank"
                rel="noreferrer"
                className="group flex flex-col items-center gap-2 rounded-control py-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className="grid size-12 place-items-center rounded-full text-white ring-1 ring-white/15 transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none"
                  style={{ backgroundColor: color }}
                >
                  <svg
                    aria-hidden
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="size-5"
                  >
                    <path d={mark} />
                  </svg>
                </span>
                {label}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="grid gap-2">
          <label htmlFor={id} className="font-medium">
            Or copy the link
          </label>
          <div className="flex items-center gap-2">
            <Input
              ref={field}
              id={id}
              readOnly
              value={link}
              className="min-w-0 flex-1"
              onFocus={(event) => {
                event.currentTarget.select();
              }}
            />
            <Button aria-live="polite" onClick={copy}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
        {/* Drawn only once opened, so never on the server. */}
        {typeof navigator.share === "function" ? (
          <Button
            variant="outline"
            onClick={() => {
              // Closing the share sheet is not a failure.
              navigator
                .share({ text: words, title: name, url: link })
                .catch(() => undefined);
            }}
          >
            <Share2 aria-hidden />
            More options
          </Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
