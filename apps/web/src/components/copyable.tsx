"use client";

import { Copy } from "lucide-react";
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
