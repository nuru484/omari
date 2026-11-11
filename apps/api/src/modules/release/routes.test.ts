import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../../app";
import { releaseRoutes } from "./routes";

const serving = (config: Parameters<typeof releaseRoutes>[0]) =>
  createApp({
    mount: (app) => {
      app.use("/v1", releaseRoutes(config));
    },
    ready: () => Promise.resolve(true),
  });
const app = serving({ minimumAppVersion: "1.4.0" });

describe("GET /v1/app-config", () => {
  it("reports the minimum app version without a session", async () => {
    await request(app)
      .get("/v1/app-config")
      .expect(200, { minimumAppVersion: "1.4.0", supportPhone: null });
  });

  it("gives the number to call for help, once there is one", async () => {
    await request(
      serving({ minimumAppVersion: "1.4.0", supportPhone: "+233302123456" }),
    )
      .get("/v1/app-config")
      .expect(200, {
        minimumAppVersion: "1.4.0",
        supportPhone: "+233302123456",
      });
  });

  it("is read only", async () => {
    const res = await request(app).post("/v1/app-config").send({}).expect(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });
});
