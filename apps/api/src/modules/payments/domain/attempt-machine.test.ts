import { describe, expect, it } from "vitest";

import { decide, nextCheckAt, type Signal } from "./attempt-machine";
import type { AttemptStatus } from "./pay-state";

const STATUSES: AttemptStatus[] = [
  "CREATED",
  "PENDING",
  "UNKNOWN",
  "FAILED",
  "SUCCEEDED",
  "REVERSED",
];
const paid = (amountMinor = 9000n, currency = "GHS"): Signal => ({
  amountMinor,
  currency,
  kind: "succeeded",
});
const at = (status: AttemptStatus) => ({ amount: 9000n, status });

describe("what a signal does to an attempt", () => {
  it("lets a success move anything that has not succeeded or been reversed, a failed one included", () => {
    for (const status of STATUSES)
      expect([status, decide(at(status), paid()).to]).toEqual([
        status,
        status === "SUCCEEDED" || status === "REVERSED" ? null : "SUCCEEDED",
      ]);
    expect(decide(at("PENDING"), paid())).toEqual({
      exception: null,
      failureCode: null,
      settle: true,
      to: "SUCCEEDED",
    });
  });

  it("records a success for the wrong amount or currency, and never settles on it (INV-12)", () => {
    for (const wrong of [paid(8000n), paid(9001n), paid(9000n, "USD")])
      expect(decide(at("PENDING"), wrong)).toEqual({
        exception: "AMOUNT_MISMATCH",
        failureCode: null,
        settle: false,
        to: "SUCCEEDED",
      });
  });

  it("lets only a live attempt fail, and keeps why", () => {
    for (const status of STATUSES) {
      const live = ["CREATED", "PENDING", "UNKNOWN"].includes(status);
      expect([
        status,
        decide(at(status), { code: "DECLINED", kind: "failed" }).to,
        decide(at(status), { kind: "not_found" }).to,
      ]).toEqual([status, live ? "FAILED" : null, live ? "FAILED" : null]);
    }
    expect(
      decide(at("UNKNOWN"), { code: "DECLINED", kind: "failed" }).failureCode,
    ).toBe("DECLINED");
    expect(decide(at("UNKNOWN"), { kind: "not_found" }).failureCode).toBe(
      "NOT_FOUND",
    );
  });

  it("moves an unanswered attempt to unknown after its minute, and to pending when the provider has it", () => {
    for (const status of STATUSES) {
      expect([status, decide(at(status), { kind: "stale" }).to]).toEqual([
        status,
        status === "CREATED" ? "UNKNOWN" : null,
      ]);
      expect([status, decide(at(status), { kind: "pending" }).to]).toEqual([
        status,
        status === "CREATED" || status === "UNKNOWN" ? "PENDING" : null,
      ]);
    }
  });
});

describe("INV-5: one payment, one completion, under any order and any repetition", () => {
  // A small deterministic generator, so a failure can be played again.
  const random = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const SIGNALS: Signal[] = [
    paid(),
    paid(),
    paid(8000n),
    { code: "DECLINED", kind: "failed" },
    { kind: "not_found" },
    { kind: "pending" },
    { kind: "stale" },
  ];

  it("holds over 10,000 random orders of everything a provider can say", () => {
    for (let run = 0; run < 10_000; run++) {
      const next = random(run + 1);
      // The sale beside the attempt: it completes once, while it still can.
      const sale = { completions: 0, open: true };
      let status: AttemptStatus = next() < 0.5 ? "CREATED" : "PENDING";
      const exceptions = new Set<string>();
      let everSucceeded = false;
      let mismatchedFirst: boolean | null = null;

      const steps = 1 + Math.floor(next() * 12);
      for (let step = 0; step < steps; step++) {
        // The sale's time may run out at any moment.
        if (next() < 0.08) sale.open = false;
        const signal = SIGNALS[Math.floor(next() * SIGNALS.length)] ?? paid();
        const decision = decide({ amount: 9000n, status }, signal);

        if (everSucceeded) {
          // Success is final: nothing said after it moves the attempt.
          expect(decision.to).toBeNull();
          expect(decision.settle).toBe(false);
        }
        if (decision.to === "SUCCEEDED") {
          everSucceeded = true;
          mismatchedFirst = decision.exception !== null;
        }
        if (decision.exception) exceptions.add(decision.exception);
        if (decision.settle) {
          expect(decision.to).toBe("SUCCEEDED");
          if (sale.open) {
            sale.completions++;
            sale.open = false;
          } else exceptions.add("LATE_SUCCESS");
        }
        status = decision.to ?? status;
      }

      // One completion at most, and only on a matching success.
      expect(sale.completions).toBeLessThanOrEqual(1);
      if (sale.completions === 1) {
        expect(status).toBe("SUCCEEDED");
        expect(mismatchedFirst).toBe(false);
      }
      // A wrong amount never completes anything (INV-12).
      if (mismatchedFirst) expect(sale.completions).toBe(0);
      // Money that moved is never lost sight of (INV-13): the sale was
      // completed, or an exception says why not.
      if (everSucceeded)
        expect(sale.completions === 1 || exceptions.size > 0).toBe(true);
      else expect(sale.completions).toBe(0);
    }
  });
});

describe("how often the provider is asked", () => {
  it("backs off from 30 seconds to two hours, and stays there", () => {
    const now = new Date("2026-11-10T12:00:00.000Z");
    const seconds = (checks: number) =>
      (nextCheckAt(checks, now).getTime() - now.getTime()) / 1000;
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 50].map(seconds)).toEqual([
      30, 60, 120, 300, 600, 1800, 3600, 7200, 7200, 7200,
    ]);
  });
});
