import {
  BarChart3,
  Boxes,
  type LucideIcon,
  MessageSquareText,
  ShoppingBasket,
  Smartphone,
  Store,
  Users,
  Wallet,
} from "lucide-react";

/*
 * What Omari does, said once and used by the home and features pages. Each
 * line names something the product does today (UI-SPEC 2.8: claims only
 * what the product does).
 */
export interface FeatureGroup {
  icon: LucideIcon;
  /** The claim, in a line. */
  lead: string;
  points: string[];
  title: string;
}

export const FEATURES: FeatureGroup[] = [
  {
    icon: ShoppingBasket,
    lead: "Ring up a sale in a few taps, by name or by scanning a barcode.",
    points: [
      "Cash, mobile money and credit, or a mix of them, on one sale",
      "Works with no internet: sales are kept on the phone and sent later",
      "Discounts with a limit you set, and returns that put stock back",
      "A receipt by SMS to the customer, with no printer",
    ],
    title: "Selling",
  },
  {
    icon: Wallet,
    lead: "Take MTN, Telecel and AT money without a POS machine.",
    points: [
      "A QR code for your shop, and one for each sale",
      "A short code customers can dial on any phone",
      "The sale closes by itself when the payment lands",
      "Paid to your own wallet, with every payout listed",
    ],
    title: "Mobile money",
  },
  {
    icon: Boxes,
    lead: "Stock that counts itself down with every sale.",
    points: [
      "Receive deliveries, with cost prices and expiry dates",
      "Warnings for what is running low or about to expire",
      "Stocktakes that show what is missing",
      "Transfers between your branches",
    ],
    title: "Stock",
  },
  {
    icon: Users,
    lead: "Know your customers, and who owes you.",
    points: [
      "A credit book: what each customer owes and has paid",
      "Reminders by SMS, and repayments by mobile money",
      "Every credit sale and repayment kept against the customer's name",
      "Import your customer list from a spreadsheet",
    ],
    title: "Customers and credit",
  },
  {
    icon: Store,
    lead: "One shop or several, with the right people on each counter.",
    points: [
      "Owner, manager, cashier and stock keeper roles",
      "A PIN for each person, so every sale has a name on it",
      "You approve each phone before it can sell",
      "Branches with their own stock and their own QR code",
    ],
    title: "Staff and branches",
  },
  {
    icon: BarChart3,
    lead: "Your day, your week and your profit, from anywhere.",
    points: [
      "Sales by day, product and member of staff, and what was paid how",
      "Expenses beside sales, so you see what is left",
      "Open the same figures in a browser at home",
      "Export your records whenever you want them",
    ],
    title: "Reports",
  },
  {
    icon: MessageSquareText,
    lead: "Bring customers back with a message.",
    points: [
      "Text your customers about new stock or a promotion",
      "Choose who gets it: everyone, a branch, or recent buyers",
      "See the cost before you send",
      "Only customers who agreed to messages are texted",
    ],
    title: "Messages",
  },
  {
    icon: Smartphone,
    lead: "Made for the phone already in your pocket.",
    points: [
      "Runs on ordinary Android phones",
      "Light on data: pictures are not downloaded to sell",
      "Sales are backed up to Omari whenever the phone is online",
      "A lost phone can be removed from your business at once",
    ],
    title: "Your phone",
  },
];
