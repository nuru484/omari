"use client";

import { BankGate } from "./shell";

/**
 * UI-SPEC 4.11 item 267: the businesses that authorised this bank. Until a
 * business does, there is nothing a bank may see.
 */
export const BankHomePage = () => (
  <BankGate>
    {(session) => (
      <section className="grid gap-4">
        <div className="grid gap-1">
          <h1 className="type-page-title">Businesses</h1>
          <p className="type-help max-w-prose">
            The businesses that have authorised {session.user.bank} to see their
            records on Omari, and for how long. A business chooses this itself,
            and can end it at any time.
          </p>
        </div>
        <p className="type-body">
          No business has authorised {session.user.bank} yet.
        </p>
      </section>
    )}
  </BankGate>
);
