import type { SiteOffers } from "@omari/core";

import { Plus } from "lucide-react";

const days = (count: number) =>
  `${String(count)} ${count === 1 ? "day" : "days"}`;

/**
 * What a shop owner asks before starting. Every answer is what the product
 * does today; the figures come from the console's settings, and an answer
 * that needs one is left out when the API cannot give it.
 */
export function questions(
  offers: null | SiteOffers,
): { answer: string; question: string }[] {
  return [
    {
      answer:
        "Yes. Cash and credit sales are recorded on your phone with no internet, and are sent to Omari when the phone is next online. Taking mobile money needs internet at the moment of payment.",
      question: "Does it work without internet?",
    },
    {
      answer:
        "Your customer scans your shop's QR code or dials your shop's short code, and approves the payment on their own phone with their own PIN. It works with MTN, Telecel and AT money. The money is paid to your mobile money wallet: the number you signed up with, which you can change later.",
      question: "How do my customers pay me by mobile money?",
    },
    ...(offers
      ? [
          {
            answer: `You can sell as soon as you sign up. Within ${days(offers.verificationDays)}, send your Ghana Card details, a selfie, and a photo of where you trade (or your certificate and TIN if the business is registered), so Omari can verify the business. Until it is verified, you can take up to GHS ${offers.unverifiedLimitGhs.toLocaleString("en-GH")} in all by mobile money. Cash and credit sales have no limit.`,
            question: "What do I need to start, and to be verified?",
          },
          {
            answer: `Omari is free for your first ${days(offers.trialDays)}. After that you pay for your plan each month by mobile money, from a link we text you. If a payment is missed, mobile money and bulk messages pause; your cash and credit sales keep working and your records are always yours to read and export.`,
            question: "What happens after the free trial?",
          },
        ]
      : []),
    {
      answer:
        "Yes. Invite a manager, cashiers or a stock keeper by their phone number. Each person signs in to the counter with their own PIN, so every sale carries the name of whoever made it, and you approve each phone before it can sell.",
      question: "Can my staff use it too?",
    },
    {
      answer:
        "An Android phone for selling. The owner and managers can also sign in from any browser, on a phone or a computer, to see reports, manage products and staff, and export records.",
      question: "What do I need to run it?",
    },
    {
      answer:
        "No. Omari never asks for your mobile money PIN, and nobody from Omari will call to ask for it. Customers approve payments on their own phones.",
      question: "Will Omari ever ask for my mobile money PIN?",
    },
  ];
}

/** The questions, each opening in place without a script. */
export function Faq({ offers }: { offers: null | SiteOffers }) {
  return (
    <div className="site-reveal mx-auto grid w-full max-w-3xl gap-4">
      {questions(offers).map((item) => (
        <details
          key={item.question}
          className="site-faq group rounded-[var(--site-leaf-small)] bg-white px-6 open:rounded-[var(--site-leaf)] sm:px-8"
        >
          <summary className="flex items-center justify-between gap-4 py-5 font-display text-lg font-extrabold tracking-tight">
            {item.question}
            <span className="site-faq-mark grid size-9 shrink-0 place-items-center rounded-full bg-[var(--site-bg)]">
              <Plus aria-hidden className="size-5" strokeWidth={2.5} />
            </span>
          </summary>
          <p className="pb-7 leading-relaxed opacity-80">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
