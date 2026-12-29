import type { Permission } from "@omari/core";
import type { Href } from "expo-router";

import {
  ChartColumn,
  FileText,
  HandCoins,
  Landmark,
  type LucideIcon,
  MessageSquare,
  Package,
  Store,
  UserCog,
  Users,
} from "./icons";

/** What a member may manage, each shown only to a role that holds its permission. */
export const MANAGE: {
  href: Href;
  icon: LucideIcon;
  permission: Permission;
  /** The colour its heading has in the web's menu. */
  tint: string;
  title: string;
}[] = [
  {
    href: "/manage/products",
    permission: "catalogue.manage",
    icon: Package,
    tint: "#D81B60",
    title: "Products",
  },
  {
    href: "/manage/customers",
    permission: "customer.view",
    icon: Users,
    tint: "#7A6FF0",
    title: "Customers",
  },
  {
    href: "/manage/invoices",
    permission: "invoice.manage",
    icon: FileText,
    tint: "#7A6FF0",
    title: "Customer invoices",
  },
  {
    href: "/manage/reports",
    permission: "report.view_operational",
    icon: ChartColumn,
    tint: "#2E9E4F",
    title: "Reports",
  },
  {
    href: "/manage/expenses",
    permission: "expense.record",
    icon: HandCoins,
    tint: "#A1724E",
    title: "Expenses",
  },
  {
    href: "/manage/messages",
    permission: "campaign.manage",
    icon: MessageSquare,
    tint: "#7A6FF0",
    title: "Offers",
  },
  {
    href: "/manage/staff",
    permission: "staff.manage",
    icon: UserCog,
    tint: "#00968A",
    title: "Staff",
  },
  {
    href: "/manage/payouts",
    permission: "report.view_financial",
    icon: Landmark,
    tint: "#A1724E",
    title: "Payouts",
  },
  {
    href: "/manage/branches",
    permission: "branch.manage",
    icon: Store,
    tint: "#00968A",
    title: "Branches",
  },
];
