import {
  type ErrorCode,
  ERRORS,
  Money,
  PAYER_NETWORKS,
  type PayerNetwork,
  type PayView as View,
} from "@omari/core";
import { CircleCheck, ShieldCheck } from "lucide-react";

const NETWORK_NAME: Record<PayerNetwork, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};

const NEVER_PIN = "Omari will never ask for your MoMo PIN.";

/** The catalogue speaks to the cashier; here the customer is reading. */
const REFUSAL: Partial<Record<ErrorCode, string>> = {
  PROVIDER_UNAVAILABLE:
    "Mobile money is not working right now. Try again soon, or pay the shop another way.",
};

/**
 * The payment page (UI-SPEC 2.4): who is being paid, how much, and one
 * thing to do. Server-rendered with a plain form and no client code, so it
 * works on a slow phone with scripts blocked. Every state here is the
 * server's: reloading shows the same thing.
 */
export function PayView({
  error = null,
  token,
  view,
}: {
  /** Why the last submit was refused, if it was. */
  error?: ErrorCode | null;
  token: string;
  view: View;
}) {
  const amount = Money.format(Money.fromWire(view.amount));
  const canPay = view.state === "PAYABLE" || view.state === "FAILED";
  const badNumber = canPay && error === "VALIDATION_FAILED";
  const refusal =
    canPay && error && !badNumber
      ? (REFUSAL[error] ?? ERRORS[error].message)
      : view.state === "FAILED" && !badNumber
        ? "That payment did not go through. You can try again."
        : null;

  return (
    <>
      <header>
        <p className="type-help">
          {view.state === "PAID"
            ? "You paid"
            : view.state === "EXPIRED"
              ? "Payment to"
              : "You are paying"}
        </p>
        <h1 className="mt-1 text-2xl leading-tight font-bold [overflow-wrap:anywhere]">
          {view.business}
        </h1>
        <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-success">
          <ShieldCheck aria-hidden className="size-4 shrink-0" />
          Verified business
        </p>
      </header>

      {view.state === "PAID" ? (
        <section className="mt-6 rounded-surface bg-success px-5 py-8 text-center text-white">
          <CircleCheck aria-hidden className="mx-auto size-14" />
          <h2 className="mt-3 text-3xl font-bold">Paid</h2>
          <p className="type-amount mt-2">{amount}</p>
          <p className="mt-3 text-base">
            Sale <span className="font-mono">{view.number}</span>
          </p>
        </section>
      ) : (
        <>
          <p className="type-amount mt-6">{amount}</p>
          <p className="type-help mt-1">
            Sale <span className="type-identifier">{view.number}</span>
          </p>
        </>
      )}

      {view.state === "PAID" ? (
        <p className="mt-5 text-base">
          The shop has been told. You can close this page.
        </p>
      ) : null}

      {view.state === "WAITING" ? (
        <section className="mt-6 rounded-surface border border-warning bg-warning-tint px-4 py-4">
          <h2 className="type-section-title flex items-center gap-2">
            <span
              aria-hidden
              className="size-2.5 shrink-0 animate-pulse rounded-full bg-warning"
            />
            Approve on your phone
          </h2>
          <p className="mt-2 text-base">
            A request for {amount} is on its way to your phone. Approve it there
            with your PIN.
          </p>
          <p className="mt-2 text-base">
            This page checks every few seconds. Keep it open.
          </p>
          <a
            href={`/pay/${token}`}
            data-inline-link
            className="mt-3 inline-flex min-h-11 items-center text-base font-semibold underline"
          >
            Check again
          </a>
        </section>
      ) : null}

      {view.state === "EXPIRED" ? (
        <section className="mt-6 rounded-surface border border-border bg-card px-4 py-4">
          <h2 className="type-section-title">This sale has expired</h2>
          <p className="mt-2 text-base">
            Nothing was paid here. Ask the shop for a new QR code.
          </p>
        </section>
      ) : null}

      {canPay ? (
        <form
          method="post"
          action={`/pay/${token}/submit`}
          className="mt-6 flex flex-col gap-5"
        >
          {refusal ? (
            <p
              role="alert"
              className="rounded-surface border border-destructive bg-destructive-tint px-4 py-3 text-base text-destructive"
            >
              {refusal}
            </p>
          ) : null}
          <div>
            <label htmlFor="msisdn" className="text-base font-semibold">
              Your mobile money number
            </label>
            <input
              id="msisdn"
              name="msisdn"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              maxLength={20}
              placeholder="024 123 4567"
              aria-invalid={badNumber || undefined}
              aria-describedby={badNumber ? "msisdn-error" : undefined}
              className="mt-1.5 h-12 w-full min-w-0 rounded-control border border-border-strong bg-card px-3.5 text-base text-foreground outline-none placeholder:text-placeholder focus-visible:border-2 focus-visible:border-primary aria-invalid:border-2 aria-invalid:border-destructive"
            />
            {badNumber ? (
              <p id="msisdn-error" className="mt-1.5 text-sm text-destructive">
                Enter a Ghana mobile money number, like 024 123 4567.
              </p>
            ) : null}
          </div>
          <fieldset>
            <legend className="text-base font-semibold">Network</legend>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {PAYER_NETWORKS.map((network) => (
                <label
                  key={network}
                  className="flex h-12 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-control border border-border-strong bg-card px-2 text-base font-semibold has-checked:border-2 has-checked:border-primary has-checked:bg-primary-tint has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
                >
                  <input
                    type="radio"
                    name="network"
                    value={network}
                    required
                    className="size-4 shrink-0 accent-primary"
                  />
                  {NETWORK_NAME[network]}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            className="h-12 cursor-pointer rounded-control bg-primary px-4 text-base font-bold text-primary-foreground outline-offset-2 outline-primary hover:bg-primary-hover focus-visible:outline-2"
          >
            Pay {amount}
          </button>
        </form>
      ) : null}

      {view.state === "PAID" || view.state === "EXPIRED" ? null : (
        <p className="type-help mt-5 text-center">{NEVER_PIN}</p>
      )}
      {/* Design 11.3: the notice for paying customers, from the page itself. */}
      <p className="type-help mt-3 text-center">
        <a href="/privacy" className="underline underline-offset-4">
          How Omari uses your number
        </a>
      </p>
    </>
  );
}
