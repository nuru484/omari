import { Router } from "express";
import { describe, expect, it } from "vitest";

import { mountRoutes } from "../routes";
import { access, assertRoutesDeclared, undeclaredRoutes } from "./access";

const noop = () => undefined;

describe("declared access", () => {
  it("passes a router whose every route declares its access, nested ones too", () => {
    const inner = Router();
    inner.get("/branches", access("business.view"), noop);
    inner.post("/webhooks/provider", access("public"), noop);
    const outer = Router();
    outer.use("/v1", inner);
    outer.get("/me", access("session"), noop);

    expect(undeclaredRoutes(outer)).toEqual([]);
    expect(() => {
      assertRoutesDeclared(outer);
    }).not.toThrow();
  });

  it("names each route that declares nothing, and refuses to start with one", () => {
    const inner = Router();
    inner.get("/branches", access("business.view"), noop);
    inner.delete("/branches/:id", noop);
    const outer = Router();
    outer.use(inner);
    outer.post("/sales", noop);

    expect(undeclaredRoutes(outer)).toEqual([
      "DELETE /branches/:id",
      "POST /sales",
    ]);
    expect(() => {
      assertRoutesDeclared(outer);
    }).toThrow(/DELETE \/branches\/:id; POST \/sales/);
  });

  it("holds for the API's own routes: mounting them does not throw", () => {
    const mounted: Router[] = [];
    mountRoutes({
      use: (_path: string, router: Router) => mounted.push(router),
    } as never);

    expect(mounted).toHaveLength(1);
    expect(undeclaredRoutes(mounted[0] ?? Router())).toEqual([]);
  });
});
