import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../../app";
import { releaseRoutes } from "./routes";

const app = createApp({
  mount: (app) => {
    app.use("/v1", releaseRoutes({ minimumAppVersion: "1.4.0" }));
  },
  ready: () => Promise.resolve(true),
});

describe("GET /v1/app-config", () => {
  it("reports the minimum app version without a session", async () => {
    await request(app)
      .get("/v1/app-config")
      .expect(200, { minimumAppVersion: "1.4.0" });
  });

  it("is read only", async () => {
    const res = await request(app).post("/v1/app-config").send({}).expect(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });
});
