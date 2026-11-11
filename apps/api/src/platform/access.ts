import type { RequestHandler, Router } from "express";

import type { OperatorPermission, Permission } from "@omari/core";

/**
 * What a route demands of whoever calls it:
 * - a permission: a member of the business in the path who holds it; the
 *   use case checks it with `authorize`
 * - "session": any signed-in person, acting on their own account
 * - "device": a phone registered and active for an approved business
 * - "public": nobody is signed in by design (sign-in itself, the payment
 *   page, a provider's webhook, the app's version check)
 * - "operator": any signed-in operator, on the console's own routes; or an
 *   operator permission, which the console use case checks
 * - "bank": a signed-in person of a bank, on the bank realm's own routes;
 *   what they may read of a business, the use case checks (INV-16)
 */
export type Access =
  | "bank"
  | "device"
  | "operator"
  | "public"
  | "session"
  | OperatorPermission
  | Permission;

const ACCESS = Symbol("access");
type Declared = { [ACCESS]?: Access } & RequestHandler;

/**
 * Declares a route's access, as its first handler. It checks nothing by
 * itself: it makes the demand visible where the route is defined, and lets
 * the API refuse to start with a route nobody declared (design 5.3).
 */
export function access(demand: Access): RequestHandler {
  const handler: Declared = (_req, _res, next) => {
    next();
  };
  handler[ACCESS] = demand;
  return handler;
}

interface Layer {
  handle: { stack?: Layer[] } & Declared;
  route?: { methods: Record<string, boolean>; path: string; stack: Layer[] };
}

/** Every route under a router that declares no access, as "METHOD path". */
export function undeclaredRoutes(router: Router): string[] {
  const missing: string[] = [];
  const walk = (layers: Layer[]) => {
    for (const layer of layers) {
      if (layer.route) {
        const declared = layer.route.stack.some(
          (handler) => handler.handle[ACCESS] !== undefined,
        );
        if (!declared)
          missing.push(
            `${Object.keys(layer.route.methods).join(",").toUpperCase()} ${layer.route.path}`,
          );
      } else if (layer.handle.stack) walk(layer.handle.stack);
    }
  };
  walk((router as unknown as { stack: Layer[] }).stack);
  return missing;
}

/** Throws at startup when any route was mounted without declaring its access. */
export function assertRoutesDeclared(router: Router): void {
  const missing = undeclaredRoutes(router);
  if (missing.length > 0)
    throw new Error(
      `Routes with no declared access: ${missing.join("; ")}. Add access(...) as the first handler.`,
    );
}
