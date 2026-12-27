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
import { isUniqueViolation, type Tx, withTenant } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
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
  kind: "APPROVED" | "LOST" | "MOVED" | "REGISTERED" | "RENAMED" | "REVOKED",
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
 * The branch a member sells at, on the phone they are signed in on (design
 * 7.3). Their account is what lets them in, so nobody approves the phone
 * and nobody lists it: suspending the person, or their new password, is
 * what stops it. Behind that it still gets a short code of its own, which
 * keeps the numbers of sales made with no internet from meeting.
 *
 * Asking again names another branch: what is sold from then on is that
 * branch's. An install holds one business's records at a time; one left
 * behind by somebody else is let go.
 */
export async function registerDevice(
  session: Session,
  businessId: string,
  input: { branchId: string; name: string },
): Promise<DeviceView> {
  const { installationHash } = session;
  if (!installationHash)
    throw new AppError("VALIDATION_FAILED", "only the app registers a phone");
  const live = await deviceByInstallation(installationHash, session.personId);
  if (live && live.businessId !== businessId) {
    if (live.member && live.member.status !== "REMOVED")
      throw new AppError("PHONE_IN_USE");
    await letGo(session, live);
  }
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
        if (
          existing?.status === "ACTIVE" &&
          existing.branchId === input.branchId
        )
          return toView(existing, session);
        const branch = await tx.branch.findUnique({
          select: { status: true },
          where: { businessId_id: { businessId, id: input.branchId } },
        });
        if (branch?.status !== "OPEN")
          throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
        if (existing) {
          const now = await tx.device.update({
            data: { branchId: input.branchId, status: "ACTIVE" },
            select: VIEW,
            where: { businessId_id: { businessId, id: existing.id } },
          });
          if (existing.status === "ACTIVE")
            await record(tx, actor, existing.id, "MOVED", {
              after: { branchId: input.branchId },
              before: { branchId: existing.branchId },
            });
          else await activated(tx, businessId, existing.id);
          return toView(now, session);
        }
        const codes = await tx.device.findMany({
          select: { code: true },
          where: { businessId },
        });
        const code = freeDeviceCode(new Set(codes.map((row) => row.code)));
        if (!code) throw new AppError("CONFLICT", "no device code is free");
        const created = await tx.device.create({
          data: {
            branchId: input.branchId,
            businessId,
            code,
            id: newId(),
            installationHash,
            name: input.name,
            registeredBy: actor.membershipId,
            status: "ACTIVE",
          },
          select: VIEW,
        });
        await record(tx, actor, created.id, "REGISTERED", {
          after: { branchId: input.branchId, code, status: "ACTIVE" },
        });
        await activated(tx, businessId, created.id);
        return toView(created, session);
      },
    );
  } catch (error) {
    // Two phones drew one code, or this one asked twice at once.
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "registration raced; try again");
    throw error;
  }
}

/** Ends an install's registration at a business the person now on it has nothing to do with. */
const letGo = (
  session: Session,
  live: { businessId: string; deviceId: string },
): Promise<void> =>
  withTenant(live.businessId, async (tx) => {
    const { count } = await tx.device.updateMany({
      data: { status: "REVOKED" },
      where: {
        businessId: live.businessId,
        id: live.deviceId,
        status: { not: "REVOKED" },
      },
    });
    if (count === 0) return;
    // Nobody of this business did it: another person signed in there.
    await writeAudit(tx, {
      action: "device.released",
      actor: { id: null, type: "SYSTEM" },
      deviceId: live.deviceId,
      realm: session.via,
      resource: { id: live.deviceId, type: "device" },
    });
  });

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
 * The phone is not coming back, or its app was put on afresh: stop waiting
 * for what it last said it holds. It stays registered, so if it does come
 * back it says so again and its sales are taken as any others.
 */
export const loseDevice = (
  session: Session,
  businessId: string,
  deviceId: string,
): Promise<DeviceView> =>
  withActor(session, businessId, "device.manage", async (tx, actor) => {
    const device = await managed(tx, actor, deviceId);
    const held = await tx.device.findUniqueOrThrow({
      select: { oldestQueuedAt: true, queueLength: true },
      where: { businessId_id: { businessId, id: deviceId } },
    });
    if (!held.queueLength && !held.oldestQueuedAt)
      return toView(device, session);
    await tx.device.update({
      data: { oldestQueuedAt: null, queueLength: 0 },
      where: { businessId_id: { businessId, id: deviceId } },
    });
    await record(tx, actor, deviceId, "LOST", {
      after: { queueLength: 0 },
      before: {
        oldestQueuedAt: held.oldestQueuedAt?.toISOString() ?? null,
        queueLength: held.queueLength,
      },
    });
    return toView(device, session);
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
