import { methodWord, Money, Quantity, type SaleReceiptView } from "@omari/core";

const money = (wire: string) => Money.format(Money.fromWire(wire));
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const two = (n: number) => String(n).padStart(2, "0");
/** "9 Nov 2026, 14:05" in Ghana's time, which is the world's own. */
const when = (iso: string) => {
  const at = new Date(iso);
  return `${String(at.getUTCDate())} ${MONTHS[at.getUTCMonth()] ?? ""} ${String(at.getUTCFullYear())}, ${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`;
};

/**
 * A sale's receipt, for whoever holds its link (design 7.19): the shop,
 * what was bought and how it was paid. Nothing of who bought. Rendered on
 * the server with no client code, like the payment page.
 */
export function ReceiptView({ receipt }: { receipt: SaleReceiptView }) {
  return (
    <>
      <header>
        <p className="type-help">Receipt from</p>
        <h1 className="mt-1 text-2xl leading-tight font-bold [overflow-wrap:anywhere]">
          {receipt.business}
        </h1>
        <p className="type-help mt-1 [overflow-wrap:anywhere]">
          {receipt.branch}
        </p>
      </header>
      <p className="type-amount mt-6">{money(receipt.total)}</p>
      <p className="type-help mt-1">
        Sale <span className="type-identifier">{receipt.number}</span>,{" "}
        {when(receipt.occurredAt)}
      </p>

      {receipt.lines.length > 0 ? (
        <section className="mt-6">
          <h2 className="type-section-title">What you bought</h2>
          <ul className="mt-2 grid gap-3">
            {receipt.lines.map((line, at) => (
              <li
                key={at}
                className="flex items-baseline justify-between gap-3 border-b pb-3"
              >
                <span className="min-w-0 text-base [overflow-wrap:anywhere]">
                  {Quantity.format(Quantity.fromWire(line.count))} x {line.name}
                </span>
                <span className="flex-none text-base font-semibold">
                  {money(line.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-6">
        <h2 className="type-section-title">How it was paid</h2>
        {receipt.tenders.length === 0 ? (
          <p className="mt-2 text-base">There was nothing to pay.</p>
        ) : (
          <ul className="mt-2 grid gap-3">
            {receipt.tenders.map((tender, at) => (
              <li
                key={at}
                className="flex items-baseline justify-between gap-3 border-b pb-3"
              >
                <span className="min-w-0 text-base">
                  {methodWord(tender.method)}
                  <span className="type-help block">
                    {tender.verified
                      ? "Confirmed by the mobile money provider"
                      : "Recorded by the shop"}
                  </span>
                </span>
                <span className="flex-none text-base font-semibold">
                  {money(tender.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="type-help mt-6">
        Keep this link: it is your receipt. For anything about this sale, show
        it to the shop.
      </p>
    </>
  );
}
