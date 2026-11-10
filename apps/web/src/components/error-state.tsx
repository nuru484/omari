import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The web's one design for a page that cannot be shown: 403, 404, 500 and
 * maintenance (UI-SPEC 4.0). The status is a word, never colour alone.
 */
export function ErrorState({
  actions,
  className,
  code,
  description,
  reference,
  title,
}: {
  actions?: ReactNode;
  className?: string;
  code: string;
  description: string;
  reference?: string | undefined;
  title: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-md flex-col items-center px-4 py-16 text-center",
        className,
      )}
    >
      <p className="type-eyebrow">{code}</p>
      <h1 className="type-page-title mt-2 [overflow-wrap:anywhere]">{title}</h1>
      <p className="type-help mt-2 max-w-[42ch]">{description}</p>
      {reference ? (
        <p className="type-help mt-4 max-w-full">
          Reference{" "}
          <span className="type-identifier text-foreground select-all [overflow-wrap:anywhere]">
            {reference}
          </span>
        </p>
      ) : null}
      {actions ? (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
