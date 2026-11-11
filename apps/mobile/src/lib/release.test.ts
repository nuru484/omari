import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import { type Api, ApiError } from "./api";
import { checkRelease } from "./release";

const answering = (body: unknown): Api => ({
  request: () => Promise.resolve(body),
});
const offline: Api = {
  request: () => Promise.reject(new ApiError(0, "OFFLINE", "No internet")),
};

describe("checkRelease", () => {
  it("asks for an update when this app is older than the API's minimum", async () => {
    const db = await testDb();
    const release = await checkRelease(
      db,
      answering({ minimumAppVersion: "1.10.0" }),
      "1.9.0",
    );
    expect(release).toEqual({
      minimumAppVersion: "1.10.0",
      supportPhone: null,
      updateRequired: true,
    });
  });

  it("remembers the number to call for help, and forgets it when there is none any more", async () => {
    const db = await testDb();
    const told = { minimumAppVersion: "1.0.0", supportPhone: "+233302123456" };
    expect(
      (await checkRelease(db, answering(told), "1.0.0")).supportPhone,
    ).toBe("+233302123456");
    // Help must still say whom to call with no internet.
    expect((await checkRelease(db, offline, "1.0.0")).supportPhone).toBe(
      "+233302123456",
    );
    const none = { minimumAppVersion: "1.0.0", supportPhone: null };
    expect(
      (await checkRelease(db, answering(none), "1.0.0")).supportPhone,
    ).toBeNull();
    // An API from before the number existed says nothing of it: nothing is shown.
    expect(
      (
        await checkRelease(
          db,
          answering({ minimumAppVersion: "1.0.0" }),
          "1.0.0",
        )
      ).supportPhone,
    ).toBeNull();
  });

  it("does not ask when the app is at or above the minimum", async () => {
    const db = await testDb();
    const api = answering({ minimumAppVersion: "1.2.0", somethingNew: 1 });
    expect((await checkRelease(db, api, "1.2.0")).updateRequired).toBe(false);
    expect((await checkRelease(db, api, "2.0.0")).updateRequired).toBe(false);
  });

  it("keeps the gate while offline, from the last answer it had", async () => {
    const db = await testDb();
    await checkRelease(db, answering({ minimumAppVersion: "2.0.0" }), "1.0.0");
    expect(await checkRelease(db, offline, "1.0.0")).toEqual({
      minimumAppVersion: "2.0.0",
      supportPhone: null,
      updateRequired: true,
    });
  });

  it("lets a phone that has never reached the API carry on", async () => {
    const db = await testDb();
    expect(await checkRelease(db, offline, "1.0.0")).toEqual({
      minimumAppVersion: null,
      supportPhone: null,
      updateRequired: false,
    });
  });

  it("ignores an answer that is not a version, keeping the last good one", async () => {
    const db = await testDb();
    await checkRelease(db, answering({ minimumAppVersion: "1.5.0" }), "1.0.0");
    const release = await checkRelease(
      db,
      answering({ minimumAppVersion: "latest" }),
      "1.0.0",
    );
    expect(release.minimumAppVersion).toBe("1.5.0");
  });

  it("lifts the gate when the minimum comes back down", async () => {
    const db = await testDb();
    await checkRelease(db, answering({ minimumAppVersion: "2.0.0" }), "1.0.0");
    const release = await checkRelease(
      db,
      answering({ minimumAppVersion: "1.0.0" }),
      "1.0.0",
    );
    expect(release.updateRequired).toBe(false);
  });
});
