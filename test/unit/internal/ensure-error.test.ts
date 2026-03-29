import assert from "node:assert/strict";
import test from "node:test";
import { ensureError } from "../../../src/internal/errors.ts";

test("ensureError preserves Error instances, wraps strings, and uses the fallback for unknown values", (): void => {
  const original = new Error("boom");

  assert.equal(ensureError(original), original);
  assert.equal(ensureError("broken").message, "broken");
  assert.equal(ensureError({ code: 1 }).message, "Unknown error");
  assert.equal(ensureError(null, "fallback").message, "fallback");
});
