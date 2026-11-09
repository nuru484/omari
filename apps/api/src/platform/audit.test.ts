import { newId } from "@omari/core";
import { describe, expect, it } from "vitest";

import { writeAudit } from "./audit";
import { appDb, opsDb, withTenant } from "./db";
import { withContext } from "./logging";

const a = newId();
const b = newId();
const entry = {
  action: "test.wrote",
  actor: { id: newId(), type: "PERSON" as const },
  after: { amount: "125050" },
  realm: "APP" as const,
  resource: { id: "r1", type: "test" },
};

describe("writeAudit", () => {
  it("records the business, request and address the transaction serves", async () => {
    const requestId = newId();
    await withContext({ ip: "::ffff:10.0.0.7", requestId }, () =>
      withTenant(a, (tx) => writeAudit(tx, entry)),
    );
    const [row] = await withTenant(a, (tx) =>
      tx.auditEvent.findMany({ where: { requestId } }),
    );
    expect(row).toMatchObject({
      after: { amount: "125050" },
      businessId: a,
      ip: "::ffff:10.0.0.7",
    });
  });

  it("is invisible to another business and outside a business", async () => {
    const requestId = newId();
    await withContext({ requestId }, () =>
      withTenant(a, (tx) => writeAudit(tx, entry)),
    );
    expect(
      await withTenant(b, (tx) =>
        tx.auditEvent.count({ where: { requestId } }),
      ),
    ).toBe(0);
    expect(await appDb.auditEvent.count({ where: { requestId } })).toBe(0);
    expect(await opsDb.auditEvent.count({ where: { requestId } })).toBe(1);
  });

  it("refuses an entry for another business", async () => {
    await expect(
      withTenant(a, (tx) => writeAudit(tx, { ...entry, businessId: b })),
    ).rejects.toThrow(/row-level security/);
  });

  it("takes a platform entry that only operators can read", async () => {
    const requestId = newId();
    await withContext({ requestId }, () =>
      appDb.$transaction((tx) =>
        writeAudit(tx, { ...entry, businessId: null }),
      ),
    );
    expect(await appDb.auditEvent.count({ where: { requestId } })).toBe(0);
    expect(
      await opsDb.auditEvent.findFirst({ where: { requestId } }),
    ).toMatchObject({ businessId: null });
  });

  it("rolls back with the change it records", async () => {
    const requestId = newId();
    await expect(
      withContext({ requestId }, () =>
        withTenant(a, async (tx) => {
          await writeAudit(tx, entry);
          throw new Error("use case failed");
        }),
      ),
    ).rejects.toThrow("use case failed");
    expect(await opsDb.auditEvent.count({ where: { requestId } })).toBe(0);
  });

  it.each([
    [
      "omari_app",
      () =>
        withTenant(
          a,
          (tx) => tx.$executeRaw`UPDATE audit_event SET reason = 'edited'`,
        ),
    ],
    [
      "omari_app",
      () => withTenant(a, (tx) => tx.$executeRaw`DELETE FROM audit_event`),
    ],
    [
      "omari_ops",
      () => opsDb.$executeRaw`UPDATE audit_event SET reason = 'edited'`,
    ],
    ["omari_ops", () => opsDb.$executeRaw`DELETE FROM audit_event`],
  ])("cannot be changed or removed by %s", async (_role, attempt) => {
    await expect(attempt()).rejects.toThrow(/permission denied/);
  });
});
