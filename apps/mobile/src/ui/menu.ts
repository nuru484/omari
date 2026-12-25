import type { Permission } from "@omari/core";
import type { Href } from "expo-router";

import {
  Boxes,
  ChartColumn,
  Coins,
  HandCoins,
  KeyRound,
  Landmark,
  type LucideIcon,
  MessageSquare,
  Package,
  Smartphone,
  Store,
  TriangleAlert,
  UserCog,
  Users,
  Wallet,
} from "./icons";

/** What a member may manage, each shown only to a role that holds its permission. */
export const MANAGE: {
  detail: string;
  href: Href;
  icon: LucideIcon;
  permission: Permission;
  /** The colour its heading has in the web's menu. */
  tint: string;
  title: string;
}[] = [
  {
    detail: "Add what you sell, set prices and barcodes",
    href: "/manage/products",
    permission: "catalogue.manage",
    icon: Package,
    tint: "#D81B60",
    title: "Products",
  },
  {
    detail: "What is on hand and what is low; receive and adjust",
    href: "/manage/stock",
    permission: "stock.view",
    icon: Boxes,
    tint: "#1E88E5",
    title: "Stock",
  },
  {
    detail: "The people who buy from you; add one with no internet",
    href: "/manage/customers",
    permission: "customer.view",
    icon: Users,
    tint: "#7A6FF0",
    title: "Customers",
  },
  {
    detail: "The day, sales, stock and credit, to read, print or share",
    href: "/manage/reports",
    permission: "report.view_operational",
    icon: ChartColumn,
    tint: "#2E9E4F",
    title: "Reports",
  },
  {
    detail: "Rent, wages, transport and what else the business spends",
    href: "/manage/expenses",
    permission: "expense.record",
    icon: HandCoins,
    tint: "#A1724E",
    title: "Expenses",
  },
  {
    detail: "News and offers by text, to customers who agreed",
    href: "/manage/messages",
    permission: "campaign.manage",
    icon: MessageSquare,
    tint: "#7A6FF0",
    title: "Messages to customers",
  },
  {
    detail: "What you have left for text messages to customers",
    href: "/manage/sms-credits",
    permission: "campaign.manage",
    icon: Coins,
    tint: "#7A6FF0",
    title: "SMS credits",
  },
  {
    detail: "Invite people, change what they can do, reset a PIN",
    href: "/manage/staff",
    permission: "staff.manage",
    icon: UserCog,
    tint: "#00968A",
    title: "Staff",
  },
  {
    detail: "Approve, rename or remove a phone",
    href: "/manage/devices",
    permission: "device.manage",
    icon: Smartphone,
    tint: "#00968A",
    title: "Phones",
  },
  {
    detail: "Where your mobile money is paid out",
    href: "/manage/wallet",
    permission: "settings.business",
    icon: Wallet,
    tint: "#A1724E",
    title: "Payout wallet",
  },
  {
    detail: "What has reached your wallet, and what is on its way",
    href: "/manage/payouts",
    permission: "report.view_financial",
    icon: Landmark,
    tint: "#A1724E",
    title: "Payouts",
  },
  {
    detail: "Payments that need a look, and late ones to decide",
    href: "/manage/issues",
    permission: "report.view_financial",
    icon: TriangleAlert,
    tint: "#D84315",
    title: "Payment issues",
  },
  {
    detail: "Add a branch, change one, or close it",
    href: "/manage/branches",
    permission: "branch.manage",
    icon: Store,
    tint: "#00968A",
    title: "Branches",
  },
  {
    detail: "Hand the business to someone else",
    href: "/manage/transfer",
    permission: "ownership.transfer",
    icon: KeyRound,
    tint: "#78909C",
    title: "Transfer ownership",
  },
];
