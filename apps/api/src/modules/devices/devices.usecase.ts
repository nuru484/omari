import {
  AppError,
  type CurrentDevice,
  type DeviceView,
  newId,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { requireRoom } from "../plans";
import { freeDeviceCode } from "./domain/code";
import { deviceByInstallation } from "./infra/device-lookup";

export interface Session {
  /** Names the install; only the app has one. */
  installationHash?: string | undefined;
  personId: string;
  via: "APP" | "WEB";
}

const VIEW = {
  branchId: true,
  code: true,
  id: true,
  installationHash: true,
  lastSeenAt: true,
  name: true,
  status: true,
} as const;

interface Row {
  branchId: string;
  code: string;
  id: string;
  installationHash: null | string;
  lastSeenAt: Date | null;
  name: null | string;
  status: DeviceView["status"];
}

const toView = (row: Row, session: Session): DeviceView => ({
  branchId: row.branchId,
  code: row.code,
  id: row.id,
  lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  name: row.name,
  status: row.status,
  thisPhone:
    session.installationHash !== undefined &&
    row.installationHash === session.installationHash,
});

async function record(
  tx: Tx,
  actor: Actor,
  deviceId: string,
  kind: "APPROVED" | "REGISTERED" | "RENAMED" | "REVOKED",
  change: { after?: object; before?: object } = {},
) {
  await tx.deviceEvent.create({
    data: {
      actorId: actor.membershipId,
      businessId: actor.businessId,
      deviceId,
      id: newId(),
      kind,
    },
  });
  await writeAudit(tx, {
    action: `device.${kind.toLowerCase()}`,
    actor: { id: actor.personId, type: "PERSON" },
    deviceId,
    realm: actor.via,
    resource: { id: deviceId, type: "device" },
    ...change,
  });
}

const activated = (tx: Tx, businessId: string, deviceId: string) =>
  appendEvent(tx, {
    aggregateId: deviceId,
    aggregateType: "device",
    payload: { businessId, deviceId },
    type: "device.activated",
  });

/**
 * Puts the phone the member is signed in on forward for a branch (design
 * 7.3). It gets a short code for its sale numbers and works at once:
 * signing in on it already took the member's password and a code sent to
 * their own number. One that was removed waits for an Owner or Manager: it
 * may be a lost phone that is still signed in. Asking again
 * from the same phone answers with the registration it already has. A phone
 * holds one business's records, so one registered elsewhere is refused
 * until it is removed there.
 */
export async function registerDevice(
  session: Session,
  businessId: string,
  input: { branchId: string; name: string },
): Promise<DeviceView> {
  const { installationHash } = session;
  if (!installationHash)
    throw new AppError("VALIDATION_FAILED", "only the app registers a phone");
  try {
    return await withActor(
      session,
      businessId,
      "device.register",
      async (tx, actor) => {
        requireTrading(actor);
        authorize(actor, "device.register", {
          branchId: input.branchId,
          businessId,
        });
        const existing = await tx.device.findFirst({
          select: VIEW,
          where: { businessId, installationHash, status: { not: "REVOKED" } },
        });
        if (existing?.status === "ACTIVE") return toView(existing, session);
        const removed =
          actor.role !== "OWNER" &&
          (await tx.device.count({
            where: { businessId, installationHash, status: "REVOKED" },
          })) > 0;
        if (existing && removed) return toView(existing, session);
        // Put forward while every phone still waited for a manager.
        if (existing) {
          await requireRoom(tx, businessId, "phone");
          await setStatus(tx, actor, existing.id, ["PENDING"], "ACTIVE");
          await activated(tx, businessId, existing.id);
          return toView({ ...existing, status: "ACTIVE" }, session);
        }
        const branch = await tx.branch.findUnique({
          select: { status: true },
          where: { businessId_id: { businessId, id: input.branchId } },
        });
        if (branch?.status !== "OPEN")
          throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
        const codes = await tx.device.findMany({
          select: { code: true },
          where: { businessId },
        });
        const code = freeDeviceCode(new Set(codes.map((row) => row.code)));
        if (!code) throw new AppError("CONFLICT", "no device code is free");
        const status = removed ? "PENDING" : "ACTIVE";
        if (status === "ACTIVE") await requireRoom(tx, businessId, "phone");
        const created = await tx.device.create({
          data: {
            branchId: input.branchId,
            businessId,
            code,
            id: newId(),
            installationHash,
            name: input.name,
            registeredBy: actor.membershipId,
            status,
          },
          select: VIEW,
        });
        await record(tx, actor, created.id, "REGISTERED", {
          after: { branchId: input.branchId, code, status },
        });
        if (status === "ACTIVE") await activated(tx, businessId, created.id);
        else
          await appendEvent(tx, {
            aggregateId: created.id,
            aggregateType: "device",
            payload: { businessId, deviceId: created.id },
            type: "device.waiting",
          });

        return toView(created, session);
      },
    );
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // The install has a live registration, or two phones drew one code.
    const live = await deviceByInstallation(installationHash, session.personId);
    if (live && live.businessId !== businessId)
      throw new AppError("PHONE_IN_USE");
    throw new AppError("CONFLICT", "registration raced; try again");
  }
}

/** The business's phones, 100 at a time, newest first. */
export const listDevices = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<{ devices: DeviceView[]; next: null | string }> =>
  withActor(session, businessId, "device.manage", async (tx, actor) => {
    const rows = await tx.device.findMany({
      orderBy: { id: "desc" },
      select: VIEW,
      take: 101,
      where: {
        businessId,
        ...(actor.branches === "ALL"
          ? {}
          : { branchId: { in: [...actor.branches] } }),
        ...(after ? { id: { lt: after } } : {}),
      },
    });
    const page = rows.slice(0, 100);
    return {
      devices: page.map((row) => toView(row, session)),
      next: rows.length > 100 ? (page.at(-1)?.id ?? null) : null,
    };
  });

/** One of the business's phones, in a branch the actor works in, or NOT_FOUND. */
async function managed(tx: Tx, actor: Actor, deviceId: string): Promise<Row> {
  const device = await tx.device.findUnique({
    select: VIEW,
    where: { businessId_id: { businessId: actor.businessId, id: deviceId } },
  });
  if (!device) throw new AppError("NOT_FOUND", "no such phone");
  authorize(actor, "device.manage", {
    branchId: device.branchId,
    businessId: actor.businessId,
  });
  return device;
}

const setStatus = (
  tx: Tx,
  actor: Actor,
  deviceId: string,
  from: DeviceView["status"][],
  to: DeviceView["status"],
) =>
  tx.device.updateMany({
    data: { status: to },
    where: { businessId: actor.businessId, id: deviceId, status: { in: from } },
  });

/** Lets a waiting phone start working. Only PENDING moves to ACTIVE (design 4.6). */
export const approveDevice = (
  session: Session,
  businessId: string,
  deviceId: string,
): Promise<DeviceView> =>
  withActor(session, businessId, "device.manage", async (tx, actor) => {
    requireTrading(actor);
    const device = await managed(tx, actor, deviceId);
    await requireRoom(tx, businessId, "phone");
    const moved = await setStatus(tx, actor, deviceId, ["PENDING"], "ACTIVE");
    if (moved.count === 0)
      throw new AppError("CONFLICT", `phone is ${device.status}`);
    await record(tx, actor, deviceId, "APPROVED", {
      after: { status: "ACTIVE" },
      before: { status: "PENDING" },
    });
    await activated(tx, businessId, deviceId);
    return toView({ ...device, status: "ACTIVE" }, session);
  });

export const renameDevice = (
  session: Session,
  businessId: string,
  deviceId: string,
  name: string,
): Promise<DeviceView> =>
  withActor(session, businessId, "device.manage", async (tx, actor) => {
    const device = await managed(tx, actor, deviceId);
    await tx.device.update({
      data: { name },
      where: { businessId_id: { businessId, id: deviceId } },
    });
    await record(tx, actor, deviceId, "RENAMED", {
      after: { name },
      before: { name: device.name },
    });
    return toView({ ...device, name }, session);
  });

/**
 * Removes a phone for good: lost, stolen or retired. It stops working at
 * its next contact, and its install may then be registered afresh. Its row
 * stays, because sales carry its code.
 */
export const revokeDevice = (
  session: Session,
  businessId: string,
  deviceId: string,
): Promise<DeviceView> =>
  withActor(session, businessId, "device.manage", async (tx, actor) => {
    const device = await managed(tx, actor, deviceId);
    const moved = await setStatus(
      tx,
      actor,
      deviceId,
      ["PENDING", "ACTIVE"],
      "REVOKED",
    );
    if (moved.count === 1) {
      await record(tx, actor, deviceId, "REVOKED", {
        after: { status: "REVOKED" },
        before: { status: device.status },
      });
      await appendEvent(tx, {
        aggregateId: deviceId,
        aggregateType: "device",
        payload: { businessId, deviceId },
        type: "device.revoked",
      });
    }
    return toView({ ...device, status: "REVOKED" }, session);
  });

/**
 * What the phone a person is signed in on is registered as, if anything:
 * how the app decides between setting the phone up, waiting for approval
 * and the counter.
 */
export async function currentDevice(
  session: Session,
): Promise<CurrentDevice | null> {
  if (!session.installationHash) return null;
  const device = await deviceByInstallation(
    session.installationHash,
    session.personId,
  );
  // Only to a member of the business it is registered for.
  if (!device?.member || device.member.status === "REMOVED") return null;
  return {
    branchId: device.branchId,
    businessId: device.businessId,
    code: device.code,
    id: device.deviceId,
    name: device.name,
    status: device.status,
  };
}
