import { z } from "zod";

import type { BrandingView } from "./branding";
import {
  type BusinessStanding,
  type BusinessStatus,
  type GeoPoint,
  type MemberRole,
  zDigitalAddress,
  zGeoPoint,
} from "./onboarding";
import { zId, zPhone } from "./schemas";

const ALL: readonly MemberRole[] = [
  "OWNER",
  "MANAGER",
  "CASHIER",
  "STOCK_KEEPER",
];
const SELLERS: readonly MemberRole[] = ["OWNER", "MANAGER", "CASHIER"];
const STOCK: readonly MemberRole[] = ["OWNER", "MANAGER", "STOCK_KEEPER"];
const MANAGERS: readonly MemberRole[] = ["OWNER", "MANAGER"];
const OWNER: readonly MemberRole[] = ["OWNER"];

/**
 * What each fixed role usually may do (design Appendix A); an owner may
 * change it for their own business (`access.ts`). The server enforces it
 * in every use case; the phone reads the same table so that what a person
 * cannot do is absent from their screens, online or not.
 */
export const PERMISSIONS = {
  /** Say what each role, and each person, may do. Never given to anyone else. */
  "access.manage": OWNER,
  /** Read the business's audit trail, operator reads included. */
  "audit.view": OWNER,
  "branch.manage": OWNER,
  "business.close": OWNER,
  /** Fill in, send and correct the business's application. */
  "business.onboard": OWNER,
  /** See the business's branches and one's own place in it. */
  "business.view": ALL,
  "campaign.manage": MANAGERS,
  "catalogue.manage": MANAGERS,
  "cost.view": MANAGERS,
  "credit.collect": SELLERS,
  "credit.give": SELLERS,
  /** Set the most a customer may owe, and when it is due. */
  "credit.terms": MANAGERS,
  "credit.write_off": MANAGERS,
  "customer.create": SELLERS,
  /** Forget a customer who asked to be: the name and number go, the money stays. */
  "customer.erase": OWNER,
  "customer.export": OWNER,
  /** Bring in a sheet of customers, with the owner's word that they agreed. */
  "customer.import": OWNER,
  "customer.view": SELLERS,
  /** A Manager manages Cashiers and Stock keepers only; see `canManageRole`. */
  "device.manage": OWNER,
  /** Put the phone one is signed in on forward for a branch. */
  "device.register": ALL,
  "expense.record": MANAGERS,
  /** Write quotes and invoices, send them and take payment for them. */
  "invoice.manage": MANAGERS,
  "ownership.transfer": OWNER,
  "price.manage": MANAGERS,
  /**
   * Change one's own name, email and photo. Not for a Cashier or a Stock
   * keeper: how they are named and pictured is how the business knows
   * them, so whoever manages them sets it.
   */
  "profile.edit": MANAGERS,
  "profit.view": MANAGERS,
  "recipe.manage": MANAGERS,
  "report.view_financial": MANAGERS,
  /** A Cashier sees their own day and a Stock keeper stock only; reports narrow it. */
  "report.view_operational": ALL,
  "sale.approve_override": MANAGERS,
  "sale.attach_details": SELLERS,
  "sale.collect_digital": SELLERS,
  "sale.create": SELLERS,
  "sale.discount_any": MANAGERS,
  "sale.discount_within_limit": SELLERS,
  "sale.return_any": MANAGERS,
  "sale.return_within_limit": SELLERS,
  "sale.view_all": MANAGERS,
  "sale.view_own": SELLERS,
  "settings.business": OWNER,
  "settlement.manage": OWNER,
  "sms_credits.buy": MANAGERS,
  /** A Manager manages Cashiers and Stock keepers only; see `canManageRole`. */
  "staff.manage": MANAGERS,
  "stock.adjust": MANAGERS,
  "stock.count": STOCK,
  "stock.receive": STOCK,
  "stock.view": ALL,
  "stock.write_off": MANAGERS,
  "stocktake.post": MANAGERS,
  "subscription.manage": OWNER,
  "transfer.create": STOCK,
  "transfer.receive": STOCK,
} as const satisfies Record<string, readonly MemberRole[]>;

export type Permission = keyof typeof PERMISSIONS;

/**
 * What someone may do here, worked out by the server on every request
 * (`accessOf`): the usual of their role unless the owner chose otherwise.
 */
export interface Access {
  permissions: readonly Permission[];
}

export const can = (who: Access, permission: Permission): boolean =>
  who.permissions.includes(permission);

/**
 * Whether a member may invite, change or remove someone of a role. Nobody
 * is made or unmade an Owner here: that is ownership transfer. An Owner
 * manages everyone else; a Manager only Cashiers and Stock keepers.
 */
export const canManageRole = (actor: MemberRole, target: MemberRole): boolean =>
  target !== "OWNER" &&
  (actor === "OWNER" || (actor === "MANAGER" && target !== "MANAGER"));

const RANK: Record<MemberRole, number> = {
  CASHIER: 1,
  MANAGER: 2,
  OWNER: 3,
  STOCK_KEEPER: 1,
};

/**
 * Whether a role stands above another. A phone is only ever given what
 * checks the PINs of people at or below the member signed in on it: a
 * six-digit PIN can be guessed from its check value, so a Cashier's phone
 * must never hold a Manager's or the Owner's (design 6.2).
 */
export const outranks = (role: MemberRole, other: MemberRole): boolean =>
  RANK[role] > RANK[other];

export const MEMBERSHIP_STATUSES = ["ACTIVE", "SUSPENDED", "REMOVED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const DEVICE_STATUSES = ["PENDING", "ACTIVE", "REVOKED"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

const zName = z.string().trim().min(2).max(120);

export const zBranchInput = z.strictObject({
  digitalAddress: zDigitalAddress.nullable().optional(),
  point: zGeoPoint.nullable().optional(),
  location: z.string().trim().min(2).max(200),
  name: zName,
});

const zStaffRole = z.enum(["MANAGER", "CASHIER", "STOCK_KEEPER"]);
const zPersonName = z.string().trim().min(2).max(80);

/** What a member may change of their own profile; an email left out is kept. */
export const zMyProfile = z.strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email().max(254))
    .nullable()
    .optional(),
  name: zPersonName,
});
export type MyProfileInput = z.output<typeof zMyProfile>;

export const zInviteStaff = z.strictObject({
  allBranches: z.boolean(),
  branchIds: z.array(zId).max(50),
  name: zPersonName,
  phone: zPhone,
  role: zStaffRole,
});

export const zUpdateStaff = z.strictObject({
  allBranches: z.boolean(),
  branchIds: z.array(zId).max(50),
  name: zPersonName,
  role: zStaffRole,
});

/** Whether a scope names a branch when it is not for all of them. */
export const scopeIsValid = (scope: {
  allBranches: boolean;
  branchIds: readonly string[];
}): boolean => scope.allBranches || scope.branchIds.length > 0;

/** What a role or a person may do; null goes back to the usual. */
export const zAccess = z.strictObject({
  permissions: z
    .array(z.enum(Object.keys(PERMISSIONS) as [Permission, ...Permission[]]))
    .max(80)
    .nullable(),
});
export const zAccessRole = zStaffRole;

export const zStaffStanding = z.strictObject({
  status: z.enum(["ACTIVE", "SUSPENDED", "REMOVED"]),
});

/** Six digits. Rejected when all one digit or a plain run, which are the first guesses. */
export const zPin = z
  .string()
  .regex(/^\d{6}$/, "A PIN is six digits")
  .refine(
    (pin) =>
      !/^(\d)\1{5}$/.test(pin) && !"01234567890 09876543210".includes(pin),
    "Choose a PIN that is harder to guess",
  );

export const zSetPin = z.strictObject({ pin: zPin });

/** What is hashed with SHA-256 to make a PIN's verifier, on the server and on the phone. */
export const pinMaterial = (salt: string, pin: string): string =>
  `${salt}:${pin}`;

/** Wrong PINs in a row before a member is locked on a phone (design 6.2). */
export const PIN_MAX_TRIES = 5;

export const zRegisterDevice = z.strictObject({
  branchId: zId,
  name: z.string().trim().min(2).max(60),
});

export const zRenameDevice = z.strictObject({
  name: z.string().trim().min(2).max(60),
});

export const zTransferOwnership = z.strictObject({ membershipId: zId });

export interface BranchView {
  digitalAddress: null | string;
  id: string;
  location: null | string;
  name: string;
  point: GeoPoint | null;
  status: "CLOSED" | "OPEN";
}

export interface StaffView {
  allBranches: boolean;
  branchIds: string[];
  hasPin: boolean;
  id: string;
  /** What colleagues call them; null shows the phone number. */
  name: null | string;
  /** Whether they have access of their own, instead of their role's. */
  ownAccess: boolean;
  permissions: Permission[];
  phone: string;
  /** Under the API's own address; null while they have none. */
  photoUrl: null | string;
  role: MemberRole;
  status: MembershipStatus;
}

export interface InvitationView {
  allBranches: boolean;
  branchIds: string[];
  businessId: string;
  /** The business the offer is from, as the invited person sees it. */
  businessName: string;
  expiresAt: string;
  id: string;
  name: string;
  phone: string;
  role: MemberRole;
}

export interface DeviceView {
  branchId: string;
  code: string;
  id: string;
  lastSeenAt: null | string;
  name: null | string;
  status: DeviceStatus;
  /** Whether this is the phone the request came from. */
  thisPhone: boolean;
}

/** What the phone a person is signed in on is registered as. */
export interface CurrentDevice {
  branchId: string;
  businessId: string;
  code: string;
  id: string;
  name: null | string;
  status: DeviceStatus;
}

/** A member as a branch's phones know them, to switch staff offline. */
export interface StaffOnPhone {
  id: string;
  name: string;
  permissions: Permission[];
  pinSalt: string;
  pinVerifier: string;
  role: MemberRole;
}

/** Who an audit entry was made by, as the business sees them. */
export const AUDIT_ACTOR_KINDS = ["STAFF", "OMARI", "SYSTEM"] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

/** What narrows a business's audit trail. */
export const zAuditFilter = z.strictObject({
  /** The start of an action's name, such as "staff." or "device.revoked". */
  action: z
    .string()
    .max(60)
    .regex(/^[a-z_.]+$/)
    .optional(),
  /** The id of the last entry of the page before. */
  after: zId.optional(),
  who: z.enum(AUDIT_ACTOR_KINDS).optional(),
});

/**
 * One entry of a business's audit trail, as its Owner reads it (design
 * 3.6). Staff are named as the business knows them. Omari's own people are
 * never named, and the reason they gave and what they wrote for themselves
 * stay with Omari: the entry says what was done and when.
 */
export interface AuditEntryView {
  action: string;
  actor: { kind: AuditActorKind; name: null | string };
  after: unknown;
  before: unknown;
  id: string;
  occurredAt: string;
  reason: null | string;
  resource: { id: null | string; type: string };
}

/** A business a person belongs to, for choosing one and for the app's gate. */
export interface MembershipView {
  /** Absent from what a phone remembered before businesses had their own look. */
  brand?: BrandingView;
  businessId: string;
  /** Whether it makes things to order, and so sees recipes. Absent from what an older phone kept. */
  madeToOrder?: boolean;
  /** Whether the person has set the PIN that switches staff on a phone. */
  hasPin: boolean;
  /** Their membership's id: what a sale names as its seller. */
  membershipId: string;
  /** What colleagues call this person here; null shows their number. */
  myName: null | string;
  /** Their email, and their photo here. Absent from what an older phone kept. */
  myEmail?: null | string;
  myPhotoUrl?: null | string;
  name: string;
  /** What they may do here: their role's, unless the owner chose otherwise. */
  permissions: Permission[];
  role: MemberRole;
  /** Whether it may trade now, and if not, why. */
  standing: BusinessStanding;
  status: BusinessStatus;
  /** When an unverified business must have sent its verification details. */
  verificationDueAt: string;
}
