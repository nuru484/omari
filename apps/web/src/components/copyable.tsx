"use client";

import { Copy, Share2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

const copy = (text: string, done: string) => {
  navigator.clipboard.writeText(text).then(
    () => toast.success(done),
    () => toast.error("Could not copy. Select it and copy it."),
  );
};

/** A link or a reference, whole, with a button that copies it. */
export function Copyable({ text }: { text: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <span className="type-identifier min-w-0 [overflow-wrap:anywhere]">
        {text}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        className="flex-none"
        aria-label={`Copy ${text}`}
        onClick={() => {
          copy(text, "Copied");
        }}
      >
        <Copy aria-hidden />
      </Button>
    </span>
  );
}

/**
 * Hands a link to another app: WhatsApp, a message, an email. A browser
 * that cannot copies it instead, to be pasted there.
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
  return (
    <Button
      variant="outline"
      onClick={() => {
        if (typeof navigator.share !== "function") {
          copy(link, "Link copied. Paste it into WhatsApp or a message.");
          return;
        }
        // Closing the share sheet is not a failure.
        navigator
          .share({ text: words, title: name, url: link })
          .catch(() => undefined);
      }}
    >
      <Share2 aria-hidden />
      Share
    </Button>
  );
}
