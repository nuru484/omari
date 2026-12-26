/*
 * Help (UI-SPEC items 259 and 260): the main tasks in short steps, the same
 * on the phone and on the web. Every name in a step is the name on the
 * screen it speaks of; change one with the other.
 */

export interface HelpTopic {
  id: string;
  /** Whether the steps are done in order, and so numbered; otherwise they are things to know. */
  ordered: boolean;
  steps: readonly string[];
  title: string;
}

export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: "cash",
    ordered: true,
    steps: [
      "Open Sell. Scan an item or find it by name. For an amount with no items, use Quick sale.",
      "Open the basket to check it, then press Charge.",
      "Choose Cash and press Record the sale.",
      "Cash and credit sales work with no internet. They are sent when the phone is next online.",
    ],
    title: "Sell for cash",
  },
  {
    id: "momo",
    ordered: true,
    steps: [
      "On Payment, choose Mobile money by QR. The phone shows a code. This needs the internet.",
      "The customer scans the code with their phone camera, enters their number, and approves the prompt on their own phone.",
      "Hand over the goods only when your phone shows Sale complete. A message on the customer's phone is not proof.",
      "If your phone says Checking this payment, wait. Do not hand over the goods yet.",
    ],
    title: "Take mobile money",
  },
  {
    id: "shop-qr",
    ordered: false,
    steps: [
      "Shop QR is your shop's own code, to print or show. The customer scans it and types what they are paying.",
      "Their payment shows on your phone under Shop QR. Open it to say what it was for.",
      "If the screen shows a code to dial, a customer with no smartphone can pay by dialling it.",
    ],
    title: "Let customers pay from the shop's QR",
  },
  {
    id: "name",
    ordered: false,
    steps: [
      "The page a customer pays on shows your business's name.",
      "Ask the customer to check the name before they approve. If it is not yours, they must not pay: someone may have put their code over yours. Tell Omari.",
    ],
    title: "Check the name on the payment page",
  },
  {
    id: "paid",
    ordered: false,
    steps: [
      "Paid means the customer's mobile money was taken and the sale is complete.",
      "Paid out means the payment provider has sent that money to your wallet, which happens later.",
      "Payouts shows each payout and the sales in it.",
    ],
    title: "Paid and Paid out",
  },
  {
    id: "never",
    ordered: false,
    steps: [
      "Omari will never ask for your mobile money PIN, or a customer's.",
      "Nobody from Omari will ask for a code texted to you. A code is for you to type into Omari yourself.",
      "A customer never types a PIN on an Omari page. They approve on their own phone's mobile money prompt.",
    ],
    title: "What Omari never asks",
  },
  {
    id: "offline",
    ordered: false,
    steps: [
      "With no internet you can still sell for cash and on credit.",
      "Those sales stay on this phone until it is online again. Sync shows what is waiting.",
      "Do not uninstall Omari while sales are waiting: they would be lost. Sign out only once they have synced.",
    ],
    title: "No internet",
  },
  {
    id: "return",
    ordered: true,
    steps: [
      "Open Sales and the sale, then Return items.",
      "Choose what came back, why, and how the money goes back.",
    ],
    title: "Take something back",
  },
  {
    id: "lost",
    ordered: true,
    steps: [
      "Open Omari on another phone or on the website, choose Forgot password, and set a new one. That signs the lost phone out.",
      "If you cannot do that now, ask the owner or a manager to suspend you under Staff. The lost phone can sell nothing from then on.",
      "Once you have another phone, sign in on it and carry on. The owner reinstates you if you were suspended.",
    ],
    title: "A phone is lost or stolen",
  },
];

/** What to say when asking for help: the same advice wherever Help is shown. */
export const HELP_REPORT =
  "Say what you were doing, on which phone, and at what time. If a screen shows a reference, read it out.";
