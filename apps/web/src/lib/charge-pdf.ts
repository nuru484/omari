import { type ChargePaper, localPhone } from "@omari/core";
import { day, figure, money, sheetPdf } from "@omari/paper";

/*
 * What a business pays Omari for, as an A4 invoice and, once it is paid, a
 * receipt: its plan by the month, texts, a sender name.
 */

const NETWORKS = { AT: "AT Money", MTN: "MTN MoMo", TELECEL: "Telecel Cash" };
const dayOf = (iso: string) => day(iso.slice(0, 10));

export function chargePdf(
  charge: ChargePaper,
  {
    payUrl,
    receipt,
  }: {
    /** Where it is paid, as printed on an invoice still open. */
    payUrl: string;
    /** The receipt, and not the invoice. Only of one that is paid. */
    receipt: boolean;
  },
): Promise<Uint8Array> {
  const word = receipt ? "Receipt" : "Invoice";
  const { contact, covers, paidAt, paidBy, state } = charge;
  const due = state === "OPEN" ? "Amount due" : "Total";
  return sheetPdf({
    facts: [
      [receipt ? "For invoice" : "Number", charge.number],
      ["Invoice date", dayOf(charge.createdAt)],
      ["Due", state === "OPEN" && covers ? dayOf(covers.from) : ""],
      ["Paid", paidAt ? dayOf(paidAt) : ""],
    ],
    file: `${word} ${charge.number}, Omari`,
    foot: `${word} ${charge.number}`,
    from: {
      lines: contact
        ? [
            contact.address,
            localPhone(contact.phone.replace(/ /g, "")),
            contact.email,
          ]
        : [],
      logo: "OMARI",
      name: "",
    },
    heads: {
      count: "Quantity",
      each: "Price (GHS)",
      name: "Description",
      total: "Amount (GHS)",
    },
    notes: [
      [
        "How to pay",
        state === "OPEN" ? `Pay by mobile money at ${payUrl}` : null,
      ],
    ],
    parties: [
      {
        lines: [charge.business.tin && `TIN ${charge.business.tin}`],
        name: charge.business.name,
        title: receipt ? "Received from" : "Bill to",
      },
      ...(receipt
        ? [
            {
              lines: paidBy
                ? [
                    `From ${paidBy.from}`,
                    paidBy.reference && `Reference ${paidBy.reference}`,
                  ]
                : ["Payment recorded by Omari"],
              name: paidBy ? NETWORKS[paidBy.network] : "Paid",
              title: "Paid with",
            },
          ]
        : []),
    ],
    rows: [
      {
        count: "1",
        each: figure(charge.amount),
        name: charge.item,
        total: figure(charge.amount),
        under: covers ? `${dayOf(covers.from)} to ${dayOf(covers.to)}` : null,
      },
    ],
    stamp: state === "PAID" ? "PAID" : state === "OPEN" ? null : "NOT OWED",
    sums: [],
    total: [receipt ? "Amount paid" : due, money(charge.amount)],
    word,
  });
}

/** What the saved file is called: "Omari-receipt-P-120394.pdf". */
export const chargeFile = (number: string, receipt: boolean): string =>
  `Omari-${receipt ? "receipt" : "invoice"}-${number.replace(/[^\w-]/g, "")}.pdf`;
