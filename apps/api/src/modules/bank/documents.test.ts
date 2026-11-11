import type {
  BankReadView,
  BankReport,
  SuppliedDocumentView,
} from "@omari/core";

import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { signedInBankUser, type TestBankUser } from "../../../test/bank";
import { ownerDb } from "../../../test/db";
import { shopWithOwner, stepUp, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Documents a business supplies to its banks itself (design 7.28, build
 * plan 10.3): put up and taken down by the owner, read only by a bank the
 * business authorises, and every reading written down.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const code = (res: { body: unknown }) => (res.body as { code: string }).code;
const pdf = () => Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(64)]);
const jpeg = () =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64)]);
const EICAR = String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`;

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const put = (shop: TestShop, title: string, bytes: Buffer) =>
  shop.owner.as.upload(
    `${shop.path}/bank-documents?title=${encodeURIComponent(title)}`,
    bytes,
    "application/octet-stream",
  );
const mine = async (shop: TestShop) =>
  (
    (await shop.owner.as.get(`${shop.path}/bank-documents`).expect(200))
      .body as { documents: SuppliedDocumentView[] }
  ).documents;
async function authorise(shop: TestShop, officer: TestBankUser) {
  await stepUp(shop.owner);
  await shop.owner.as
    .post(`${shop.path}/bank-access`, {
      bankId: officer.bankId,
      days: 90,
      historyMonths: 12,
      scope: "SALES",
    })
    .expect(201);
}
const report = async (officer: TestBankUser, shop: TestShop) =>
  (await officer.as.get(`/businesses/${shop.businessId}/report`).expect(200))
    .body as BankReport;

describe("documents a business supplies", () => {
  it("are put up by the owner as a PDF or a photo, named, and taken down again", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    expect(await mine(shop)).toEqual([]);

    const file = pdf();
    const made = (
      await put(shop, "  Certificate of registration ", file).expect(201)
    ).body as SuppliedDocumentView;
    expect(made).toEqual({
      contentType: "application/pdf",
      id: expect.any(String) as string,
      size: file.length,
      title: "Certificate of registration",
      uploadedAt: expect.any(String) as string,
    });
    await put(shop, "Shop front", jpeg()).expect(201);
    expect((await mine(shop)).map((document) => document.title)).toEqual([
      "Shop front",
      "Certificate of registration",
    ]);

    // What it is, is read from its bytes: a page is not a document, and neither is a virus.
    expect(
      code(await put(shop, "A web page", Buffer.from("<html>")).expect(422)),
    ).toBe("FILE_REJECTED");
    expect(
      code(
        await put(
          shop,
          "Infected",
          Buffer.concat([pdf(), Buffer.from(EICAR)]),
        ).expect(422),
      ),
    ).toBe("FILE_REJECTED");
    await put(shop, "x", pdf()).expect(400);

    // The owner's alone, and this business's alone.
    await manager.as.get(`${shop.path}/bank-documents`).expect(403);
    await other.owner.as.get(`${shop.path}/bank-documents`).expect(404);
    await other.owner.as
      .post(`${other.path}/bank-documents/${made.id}/remove`)
      .expect(404);

    await shop.owner.as
      .post(`${shop.path}/bank-documents/${made.id}/remove`)
      .expect(204);
    expect((await mine(shop)).map((document) => document.title)).toEqual([
      "Shop front",
    ]);
    // Taking down what is already down changes nothing.
    await shop.owner.as
      .post(`${shop.path}/bank-documents/${made.id}/remove`)
      .expect(204);
  });

  it("stop being taken once twenty are up", async () => {
    const shop = await shopWithOwner(app);
    // As the schema owner, inside the business: row-level security binds it too.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.businessSuppliedDocument.createMany({
        data: Array.from({ length: 20 }, (_, at) => ({
          businessId: shop.businessId,
          contentType: "application/pdf",
          id: `00000000-0000-7000-8000-${String(at).padStart(12, "0")}`,
          sha256: "0".repeat(64),
          size: 1,
          storageKey: `${shop.businessId}/bank-documents/${String(at)}.pdf`,
          title: `Paper ${String(at)}`,
          uploadedBy: shop.owner.personId,
        })),
      });
    });

    expect(code(await put(shop, "One too many", pdf()).expect(429))).toBe(
      "RATE_LIMITED",
    );
  });

  it("are shown to a bank the business authorises, opened by it, and each opening written down", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const elsewhere = await signedInBankUser(app);
    const file = pdf();
    const kept = (await put(shop, "Bank statement, June", file).expect(201))
      .body as SuppliedDocumentView;
    const taken = (await put(shop, "Old licence", jpeg()).expect(201))
      .body as SuppliedDocumentView;
    await shop.owner.as
      .post(`${shop.path}/bank-documents/${taken.id}/remove`)
      .expect(204);
    const path = (id: string) =>
      `/businesses/${shop.businessId}/documents/${id}`;

    // Nothing without an authorisation.
    await officer.as.get(path(kept.id)).expect(404);
    await authorise(shop, officer);

    // The report names what is up, and nothing that was taken down.
    expect((await report(officer, shop)).documents).toEqual([kept]);

    const opened = await officer.as.get(path(kept.id)).expect(200);
    expect(Buffer.compare(opened.body as Buffer, file)).toBe(0);
    expect(opened.get("Content-Type")).toBe("application/pdf");
    expect(opened.get("Cache-Control")).toBe("no-store");
    expect(opened.get("X-Content-Type-Options")).toBe("nosniff");

    // Taken down, another bank, and no such document: all the same answer.
    await officer.as.get(path(taken.id)).expect(404);
    await elsewhere.as.get(path(kept.id)).expect(404);
    await officer.as
      .get(path("01900000-0000-7000-8000-000000000000"))
      .expect(404);

    const { reads } = (
      await shop.owner.as.get(`${shop.path}/bank-access/reads`).expect(200)
    ).body as { reads: BankReadView[] };
    expect(reads.map((read) => read.what)).toEqual(["document", "report"]);

    // Once access has ended, so has this.
    const [standing] = (
      (await shop.owner.as.get(`${shop.path}/bank-access`).expect(200))
        .body as { authorisations: { id: string }[] }
    ).authorisations;
    await shop.owner.as
      .post(`${shop.path}/bank-access/${standing?.id ?? ""}/end`)
      .expect(204);
    await officer.as.get(path(kept.id)).expect(403);
  });
});
