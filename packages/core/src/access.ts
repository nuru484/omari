import type { MemberRole } from "./onboarding";
import { can, type Access, type Permission, PERMISSIONS } from "./staff";

/*
 * What an owner may change about access. Each fixed role has its usual
 * permissions (`PERMISSIONS`). An owner makes a role allow more or less in
 * their own business, and may give one person access of their own, which
 * then stands instead of their role's.
 */

export type StaffRole = Exclude<MemberRole, "OWNER">;

/** Every member has these, whatever is chosen: without them nothing opens. */
const ALWAYS: readonly Permission[] = ["business.view", "device.register"];

export interface AccessItem {
  label: string;
  /** Given and taken together. */
  permissions: readonly Permission[];
  /** The one role it means anything to. */
  only?: StaffRole;
}

/**
 * What can be given, in the words an owner reads. What is not here is the
 * owner's alone: the payout wallet, the plan, closing the business, handing
 * it over, and access itself.
 */
export const ACCESS_GROUPS: readonly {
  items: readonly AccessItem[];
  title: string;
}[] = [
  {
    items: [
      {
        label: "Sell and take payments",
        permissions: [
          "sale.create",
          "sale.collect_digital",
          "sale.view_own",
          "sale.attach_details",
        ],
      },
      {
        label: "Give discounts up to your limit",
        permissions: ["sale.discount_within_limit"],
      },
      { label: "Give any discount", permissions: ["sale.discount_any"] },
      {
        label: "Take returns up to your limit",
        permissions: ["sale.return_within_limit"],
      },
      { label: "Take any return", permissions: ["sale.return_any"] },
      {
        label: "Approve what others may not do alone",
        permissions: ["sale.approve_override"],
      },
      { label: "See everyone's sales", permissions: ["sale.view_all"] },
    ],
    title: "Selling",
  },
  {
    items: [
      {
        label: "See and add customers",
        permissions: ["customer.view", "customer.create"],
      },
      { label: "Sell on credit", permissions: ["credit.give"] },
      { label: "Take credit repayments", permissions: ["credit.collect"] },
      { label: "Send quotes and invoices", permissions: ["invoice.manage"] },
      {
        label: "Set credit limits and due dates",
        permissions: ["credit.terms"],
      },
      {
        label: "Write off what a customer owes",
        permissions: ["credit.write_off"],
      },
      { label: "Send offers by SMS", permissions: ["campaign.manage"] },
      { label: "Buy SMS", permissions: ["sms_credits.buy"] },
      {
        label: "Import and export customers",
        permissions: ["customer.import", "customer.export"],
      },
      {
        label: "Erase a customer who asks",
        permissions: ["customer.erase"],
      },
    ],
    title: "Customers",
  },
  {
    items: [
      { label: "See stock", permissions: ["stock.view"] },
      {
        label: "Add and edit products",
        permissions: ["catalogue.manage", "recipe.manage"],
      },
      { label: "Change prices", permissions: ["price.manage"] },
      { label: "Receive stock", permissions: ["stock.receive"] },
      { label: "Count stock", permissions: ["stock.count"] },
      { label: "Finish a stocktake", permissions: ["stocktake.post"] },
      {
        label: "Move stock between branches",
        permissions: ["transfer.create", "transfer.receive"],
      },
      { label: "Correct stock levels", permissions: ["stock.adjust"] },
      {
        label: "Write off damaged or expired stock",
        permissions: ["stock.write_off"],
      },
      { label: "See what items cost you", permissions: ["cost.view"] },
    ],
    title: "Products and stock",
  },
  {
    items: [
      {
        label: "See the day's figures",
        permissions: ["report.view_operational"],
      },
      {
        label: "See all reports, payouts and payment issues",
        permissions: ["report.view_financial"],
      },
      { label: "See profit", permissions: ["profit.view"] },
      { label: "Record expenses", permissions: ["expense.record"] },
    ],
    title: "Money and reports",
  },
  {
    items: [
      {
        label: "Change their own name and photo",
        permissions: ["profile.edit"],
      },
      {
        label: "Manage cashiers and stock keepers",
        only: "MANAGER",
        permissions: ["staff.manage"],
      },
      { label: "Manage branches", permissions: ["branch.manage"] },
      {
        label: "Change shop settings",
        permissions: ["settings.business"],
      },
      { label: "Read the audit trail", permissions: ["audit.view"] },
    ],
    title: "The shop",
  },
];

/** What a permission cannot be used without. */
const NEEDS: Partial<Record<Permission, readonly Permission[]>> = {
  "campaign.manage": ["customer.view"],
  "credit.collect": ["customer.view"],
  "credit.give": ["customer.view", "sale.create"],
  "credit.terms": ["customer.view"],
  "credit.write_off": ["customer.view"],
  "customer.create": ["customer.view"],
  "invoice.manage": ["customer.view", "credit.give", "credit.collect"],
  "customer.erase": ["customer.view"],
  "customer.export": ["customer.view"],
  "customer.import": ["customer.view", "customer.create"],
  "profit.view": ["report.view_financial"],
  "report.view_financial": ["report.view_operational"],
  "sale.discount_any": ["sale.discount_within_limit"],
  "sale.discount_within_limit": ["sale.create"],
  "sale.return_any": ["sale.return_within_limit"],
  "sale.return_within_limit": ["sale.view_own"],
  "sale.view_all": ["sale.view_own"],
  "stock.adjust": ["stock.view"],
  "stock.count": ["stock.view"],
  "stock.receive": ["stock.view"],
  "stock.write_off": ["stock.view"],
  "stocktake.post": ["stock.count"],
  "transfer.create": ["stock.view"],
  "transfer.receive": ["stock.view"],
};

/** The ones that come given and taken together with a permission. */
const itemOf = (permission: Permission): readonly Permission[] =>
  ACCESS_GROUPS.flatMap(({ items }) => items).find((item) =>
    item.permissions.includes(permission),
  )?.permissions ?? [permission];

const mayHold = (role: StaffRole, permission: Permission): boolean =>
  ACCESS_GROUPS.some(({ items }) =>
    items.some(
      (item) =>
        item.permissions.includes(permission) &&
        (item.only === undefined || item.only === role),
    ),
  );

export const isPermission = (value: unknown): value is Permission =>
  typeof value === "string" && Object.hasOwn(PERMISSIONS, value);

/**
 * A list as it may stand for a role: only what can be given, with whatever
 * each needs, in one order. The same choice always reads the same.
 */
export function tidyAccess(
  role: StaffRole,
  permissions: readonly unknown[],
): Permission[] {
  const held = new Set<Permission>(ALWAYS);
  const add = (permission: Permission) => {
    if (held.has(permission) || !mayHold(role, permission)) return;
    held.add(permission);
    for (const needed of NEEDS[permission] ?? []) add(needed);
  };
  for (const one of permissions) if (isPermission(one)) add(one);
  return (Object.keys(PERMISSIONS) as Permission[]).filter((one) =>
    held.has(one),
  );
}

/** What a fixed role allows until an owner changes it. */
export const usualAccess = (role: MemberRole): Permission[] =>
  (Object.keys(PERMISSIONS) as Permission[]).filter((permission) =>
    PERMISSIONS[permission].includes(role),
  );

/** What an owner changed roles to allow; one left out keeps its usual access. */
export type RoleAccess = Partial<Record<StaffRole, Permission[]>>;

/**
 * What a member may do: an owner everything; anyone else the access given
 * to them alone, else what the owner made their role allow, else the
 * role's usual. Both lists come from the database as they were kept.
 */
export function accessOf(
  role: MemberRole,
  byRole: unknown,
  own: unknown,
): Permission[] {
  if (role === "OWNER") return usualAccess(role);
  const forRole =
    byRole && typeof byRole === "object"
      ? (byRole as Record<string, unknown>)[role]
      : null;
  const chosen = Array.isArray(own)
    ? own
    : Array.isArray(forRole)
      ? forRole
      : null;
  return chosen ? tidyAccess(role, chosen) : usualAccess(role);
}

/**
 * The list with an item given or taken. Giving brings what it needs;
 * taking takes what cannot work without it.
 */
export function withItem(
  role: StaffRole,
  held: readonly Permission[],
  item: AccessItem,
  on: boolean,
): Permission[] {
  if (on) return tidyAccess(role, [...held, ...item.permissions]);
  const gone = new Set<Permission>(item.permissions);
  for (let size = 0; size !== gone.size;) {
    size = gone.size;
    for (const one of held)
      if ((NEEDS[one] ?? []).some((needed) => gone.has(needed)))
        for (const partner of itemOf(one)) gone.add(partner);
  }
  return tidyAccess(
    role,
    held.filter((one) => !gone.has(one)),
  );
}

/** Whether a list holds all of an item. */
export const holdsItem = (who: Access, item: AccessItem): boolean =>
  item.permissions.every((permission) => can(who, permission));

/** What a list holds that another does not. */
export const beyond = (
  list: readonly Permission[],
  other: readonly Permission[],
): Permission[] => list.filter((permission) => !other.includes(permission));

/** A role in a business, as its owner reads and changes it. */
export interface RoleView {
  /** Whether the owner changed it from the usual. */
  changed: boolean;
  members: number;
  permissions: Permission[];
  role: MemberRole;
}
