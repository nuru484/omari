import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner, stepUp } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

// A row at a time, so that a file is always more than one reading.
vi.mock("../../platform/page-size", async (original) => ({
  ...(await original<typeof import("../../platform/page-size")>()),
  FILE_PAGE: 1,
}));

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

describe("a business's own records", () => {
  it("are the owner's to download, after a fresh code, as spreadsheets any program opens", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    await shop.owner.as
      .post(`${shop.path}/customers`, {
        id: "01900000-0000-7000-8000-0000000000aa",
        name: "=Ama, the baker",
        phone: "0241112223",
      })
      .expect(201);

    await manager.as.post(`${shop.path}/export`).expect(403);
    // Leave to export customers is not leave to take out everything else.
    await opsDb.membership.update({
      data: { permissions: ["customer.view", "customer.export"] },
      where: {
        businessId_id: {
          businessId: shop.businessId,
          id: manager.membershipId,
        },
      },
    });
    await stepUp(manager);
    await manager.as.post(`${shop.path}/export`).expect(403);
    await shop.owner.as.post(`${shop.path}/export`).expect(403);
    await stepUp(shop.owner);
    const { path: link } = (
      await shop.owner.as.post(`${shop.path}/export`).expect(200)
    ).body as { path: string };

    const file = await request(app)
      .get(link)
      .buffer(true)
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on("data", (part: Buffer) => parts.push(part));
        res.on("end", () => {
          done(null, Buffer.concat(parts));
        });
      })
      .expect(200);
    const at = path.join(mkdtempSync(path.join(tmpdir(), "omari-")), "all.zip");
    writeFileSync(at, file.body as Buffer);
    // Read by a program that is not ours.
    const read = (script: string) =>
      execFileSync("python3", ["-I", "-c", script, at], { encoding: "utf8" });
    expect(
      read(
        "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), *z.namelist())",
      ).trim(),
    ).toBe(
      "None sales.csv items-sold.csv payments.csv products.csv stock.csv customers.csv expenses.csv",
    );
    // A name a spreadsheet would run as a formula is made plain text.
    expect(
      read(
        "import zipfile,sys; print(zipfile.ZipFile(sys.argv[1]).read('customers.csv').decode('utf-8-sig'))",
      ),
    ).toContain('"\'=Ama, the baker",024 111 2223,0.00');

    await request(app)
      .get(`${link.slice(0, -4)}aaaa`)
      .expect(404);
  });
});
