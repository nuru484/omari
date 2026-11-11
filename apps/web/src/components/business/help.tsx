"use client";

import { HELP_REPORT, HELP_TOPICS, localPhone } from "@omari/core";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { useAppConfigQuery } from "@/redux/business-api";

/**
 * UI-SPEC 4.10 item 260: the main tasks in short steps, and whom to call.
 * The topics are the app's own, word for word, so an owner reading here can
 * talk a cashier through what the phone shows.
 */
export function Help() {
  // No number, or none yet: the page says whom to ask and stays whole.
  const supportPhone = useAppConfigQuery().data?.supportPhone ?? null;
  return (
    <div className="grid gap-8">
      <div className="grid gap-1">
        <h1 className="type-page-title">Help</h1>
        <p className="type-help max-w-prose">
          How to do the main things in the Omari app on a phone, in short steps.
        </p>
      </div>
      <div className="grid max-w-prose gap-8">
        {HELP_TOPICS.map((topic) => (
          <section key={topic.id} className="grid gap-2">
            <h2 className="type-section-title">{topic.title}</h2>
            <Steps ordered={topic.ordered}>
              {topic.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </Steps>
          </section>
        ))}
        <section className="grid gap-2">
          <h2 className="type-section-title">Ask Omari</h2>
          {supportPhone ? (
            <p className="type-body">
              Call Omari&apos;s help line:{" "}
              {/* Tall enough to press with a thumb. */}
              <a
                href={`tel:${supportPhone}`}
                className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              >
                {localPhone(supportPhone)}
              </a>
            </p>
          ) : (
            <p className="type-body">
              Ask the person at Omari who set up your business.
            </p>
          )}
          <p className="type-help">{HELP_REPORT}</p>
        </section>
      </div>
    </div>
  );
}

/** Numbered when the order matters, marked otherwise. */
function Steps({
  children,
  ordered,
}: {
  children: ReactNode;
  ordered: boolean;
}) {
  const List = ordered ? "ol" : "ul";
  return (
    <List
      className={cn(
        "type-body grid gap-1.5 pl-5",
        ordered ? "list-decimal" : "list-disc",
      )}
    >
      {children}
    </List>
  );
}
