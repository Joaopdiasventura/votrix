import assert from "node:assert/strict";
import test from "node:test";
import { Router } from "../../../src/router.ts";
import { startRouter } from "../../../test-support/http.ts";

test("Router matches root, static, and dynamic routes while preserving static precedence", async (t): Promise<void> => {
  const router = new Router();

  router.get("", () => ({ route: "root" }));
  router.get("/users/list", () => ({ route: "static" }));
  router.get("/users/:id", (req) => ({ id: req.params.id, route: "dynamic" }));

  const { baseUrl } = await startRouter(t, router);

  const rootResponse = await fetch(`${baseUrl}/`);
  const staticResponse = await fetch(`${baseUrl}/users/list`);
  const dynamicResponse = await fetch(`${baseUrl}/users/42`);

  assert.deepEqual(await rootResponse.json(), { route: "root" });
  assert.deepEqual(await staticResponse.json(), { route: "static" });
  assert.deepEqual(await dynamicResponse.json(), {
    id: "42",
    route: "dynamic",
  });
});

test("Router parses params and query values per matched request", async (t): Promise<void> => {
  const router = new Router();
  router.get("/search/:term", (req) => ({
    params: req.params,
    query: req.query,
  }));

  const { baseUrl } = await startRouter(t, router);

  const firstResponse = await fetch(
    `${baseUrl}/search/books?q=hello+world&redirect=%2Fdocs%2Fintro&bad=%E0%A4%A`,
  );
  const secondResponse = await fetch(`${baseUrl}/search/music`);

  assert.deepEqual(await firstResponse.json(), {
    params: { term: "books" },
    query: {
      bad: "%E0%A4%A",
      q: "hello world",
      redirect: "/docs/intro",
    },
  });
  assert.deepEqual(await secondResponse.json(), {
    params: { term: "music" },
    query: {},
  });
});

test("Router supports sync, async, next-based handlers, and returns 404 for misses or unsupported methods", async (t): Promise<void> => {
  const router = new Router();

  router.get("/sync", () => ({ mode: "sync" }));
  router.get("/async", async () => ({ mode: "async" }));
  router.get("/manual", async (_req, res, next) => {
    res.statusCode = 201;
    res.end("manual");
    await next();
    return undefined;
  });

  const { baseUrl } = await startRouter(t, router);

  const syncResponse = await fetch(`${baseUrl}/sync`);
  const asyncResponse = await fetch(`${baseUrl}/async`);
  const manualResponse = await fetch(`${baseUrl}/manual`);
  const headResponse = await fetch(`${baseUrl}/sync`, { method: "HEAD" });
  const missingResponse = await fetch(`${baseUrl}/missing?bad=%E0%A4%A`);

  assert.deepEqual(await syncResponse.json(), { mode: "sync" });
  assert.deepEqual(await asyncResponse.json(), { mode: "async" });
  assert.equal(manualResponse.status, 201);
  assert.equal(await manualResponse.text(), "manual");
  assert.equal(headResponse.status, 404);
  assert.equal(missingResponse.status, 404);
  assert.equal(await missingResponse.text(), "Not Found");
});
