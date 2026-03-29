import assert from "node:assert/strict";
import test from "node:test";
import * as publicApi from "../../src/index.ts";

test("public API exports the framework entry points", (): void => {
  assert.equal(typeof publicApi.App, "function");
  assert.equal(typeof publicApi.Router, "function");
  assert.equal(typeof publicApi.AsyncLogger, "function");
  assert.equal(typeof publicApi.createParseBodyMiddleware, "function");
  assert.equal(typeof publicApi.createRequestLoggerMiddleware, "function");
});
