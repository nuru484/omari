import request from "supertest";
import { expect, it } from "vitest";

import { createApp } from "../app";
import { pageSize } from "./page-size";

const app = createApp({
  mount: (express) => {
    express.get("/list", (req, res) => {
      res.json({ query: req.query, size: pageSize(20) });
    });
  },
  ready: () => Promise.resolve(true),
});

it("reads how many rows a reader wants, and leaves a list's own filters alone", async () => {
  const read = async (path: string) =>
    (await request(app).get(path).expect(200)).body as unknown;
  expect(await read("/list?after=x")).toEqual({
    query: { after: "x" },
    size: 20,
  });
  expect(await read("/list?limit=10&after=x")).toEqual({
    query: { after: "x" },
    size: 10,
  });
  for (const limit of ["0", "101", "ten", "2.5", ""])
    await request(app).get(`/list?limit=${limit}`).expect(400);
});
