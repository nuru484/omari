import { AppError, type BankRow, newId, newToken } from "@omari/core";

import { hashToken } from "../../platform/auth";
import { isUniqueViolation } from "../../platform/db";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

const DAY = 24 * 3_600_000;
/** How long a new bank user has to choose their password. */
const SETUP_TTL_MS = 7 * DAY;

/*
 * Banks and their people (design 7.28, UI-SPEC 4.11 item 271): an operator
 * adds each one, by hand, once the client has agreed to work with the bank.
 * Nobody signs themselves up to read businesses' records.
 */

/**
 * The banks, in the order they were added, each with its people.
 *
 * ponytail: every bank at once, to 200, and each bank's first 100 people.
 * A handful of banks is expected; page it if that stops being true.
 */
export const listBanks = (
  operator: OperatorContext,
): Promise<{ banks: BankRow[] }> =>
  withOperatorScope(operator, { permission: "bank.manage" }, async (tx) => {
    const banks = await tx.bank.findMany({
      orderBy: { id: "asc" },
      select: {
        active: true,
        id: true,
        name: true,
        users: {
          orderBy: { id: "asc" },
          select: {
            email: true,
            id: true,
            name: true,
            status: true,
            totpConfirmedAt: true,
          },
          take: 100,
        },
      },
      take: 200,
    });
    return {
      banks: banks.map((bank) => ({
        ...bank,
        users: bank.users.map(({ totpConfirmedAt, ...user }) => ({
          ...user,
          twoFactor: totpConfirmedAt !== null,
        })),
      })),
    };
  });

export async function createBank(
  operator: OperatorContext,
  input: { name: string },
): Promise<{ id: string }> {
  try {
    return await withOperatorScope(
      operator,
      { permission: "bank.manage" },
      async (tx) => {
        const id = newId();
        await tx.bank.create({ data: { id, name: input.name } });
        await auditAs(tx, operator, {
          action: "bank.created",
          after: { name: input.name },
          resource: { id, type: "bank" },
        });
        return { id };
      },
    );
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "a bank has that name");
    throw error;
  }
}

/**
 * Stops, or starts again, working with a bank. Stopped, its people are
 * signed out at their next request and cannot sign in, and no business can
 * authorise it.
 */
export const setBankActive = (
  operator: OperatorContext,
  bankId: string,
  active: boolean,
): Promise<void> =>
  withOperatorScope(operator, { permission: "bank.manage" }, async (tx) => {
    const changed = await tx.bank.updateMany({
      data: { active },
      where: { active: !active, id: bankId },
    });
    if (changed.count === 0) {
      if ((await tx.bank.count({ where: { id: bankId } })) === 0)
        throw new AppError("NOT_FOUND", "no such bank");
      return;
    }
    await auditAs(tx, operator, {
      action: active ? "bank.reinstated" : "bank.stopped",
      resource: { id: bankId, type: "bank" },
    });
  });

/**
 * Adds a person at a bank, and makes the one-time link that lets them
 * choose a password.
 *
 * ponytail: the link is shown to the operator, to pass on by hand. It is
 * emailed once mail exists (design 8.8).
 */
export async function addBankUser(
  operator: OperatorContext,
  bankId: string,
  input: { email: string; name: string },
): Promise<{ id: string; setupToken: string }> {
  try {
    return await withOperatorScope(
      operator,
      { permission: "bank.manage" },
      async (tx) => {
        if (
          (await tx.bank.count({ where: { active: true, id: bankId } })) === 0
        )
          throw new AppError("NOT_FOUND", "no such bank in use");
        const [id, setupToken] = [newId(), newToken()];
        await tx.bankUser.create({
          data: {
            ...input,
            bankId,
            id,
            setupExpiresAt: new Date(Date.now() + SETUP_TTL_MS),
            setupHash: hashToken(setupToken),
          },
        });
        await auditAs(tx, operator, {
          action: "bank_user.created",
          after: { bankId, email: input.email },
          resource: { id, type: "bank_user" },
        });
        return { id, setupToken };
      },
    );
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "someone has that email");
    throw error;
  }
}

/**
 * Deactivates a bank's person, or brings them back. Deactivated, their
 * sessions end at once. Someone who never chose a password stays invited.
 */
export const setBankUserActive = (
  operator: OperatorContext,
  bankId: string,
  userId: string,
  active: boolean,
): Promise<void> =>
  withOperatorScope(operator, { permission: "bank.manage" }, async (tx) => {
    const user = await tx.bankUser.findFirst({
      select: { passwordHash: true, status: true },
      where: { bankId, id: userId },
    });
    if (!user) throw new AppError("NOT_FOUND", "no such bank user");
    const status = !active
      ? "DEACTIVATED"
      : user.passwordHash
        ? "ACTIVE"
        : "INVITED";
    if (status === user.status) return;
    await tx.bankUser.update({ data: { status }, where: { id: userId } });
    if (status === "DEACTIVATED")
      await tx.bankSession.updateMany({
        data: { revokedAt: new Date() },
        where: { bankUserId: userId, revokedAt: null },
      });
    await auditAs(tx, operator, {
      action: "bank_user.changed",
      after: { status },
      before: { status: user.status },
      resource: { id: userId, type: "bank_user" },
    });
  });
