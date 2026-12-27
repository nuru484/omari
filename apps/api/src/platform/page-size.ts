import { AppError } from "@omari/core";
import type { RequestHandler } from "express";

import { currentContext } from "./logging";

/** The most rows one page of any list may hold. */
const MOST = 100;

/** Rows read at a time into a file of everything a business has: none of it is held. */
export const FILE_PAGE = 1000;

/**
 * Reads `limit`, how many rows a reader wants on a page, from any list's
 * address. It is taken off the query here, so each route's own rules on its
 * filters stay exact, and kept with the request for whoever reads the list.
 */
export const pageLimit: RequestHandler = (req, _res, next) => {
  if (req.method !== "GET" || !("limit" in req.query)) {
    next();
    return;
  }
  const { limit, ...rest } = req.query;
  const asked = typeof limit === "string" ? Number(limit) : Number.NaN;
  if (!Number.isInteger(asked) || asked < 1 || asked > MOST)
    throw new AppError(
      "VALIDATION_FAILED",
      `limit is a whole number from 1 to ${String(MOST)}`,
    );
  Object.defineProperty(req, "query", {
    configurable: true,
    enumerable: true,
    value: rest,
    writable: true,
  });
  const context = currentContext();
  if (context) context.pageSize = asked;
  next();
};

/** How many rows this request's page holds: what was asked for, or the list's own number. */
export const pageSize = (own = 50): number => currentContext()?.pageSize ?? own;
