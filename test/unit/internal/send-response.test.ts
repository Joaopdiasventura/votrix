import assert from "node:assert/strict";
import test from "node:test";
import { sendResponse } from "../../../src/internal/response.ts";
import { StubResponse } from "../../../test-support/fake-http.ts";

test("sendResponse serializes undefined, string, JSON, and binary payloads", (): void => {
  const emptyResponse = new StubResponse();
  sendResponse(emptyResponse.asFrameworkResponse(), undefined);
  assert.equal(emptyResponse.statusCode, 204);
  assert.equal(emptyResponse.bodyAsString(), "");

  const textResponse = new StubResponse();
  sendResponse(textResponse.asFrameworkResponse(), "hello");
  assert.equal(
    textResponse.headers.get("content-type"),
    "text/plain; charset=utf-8",
  );
  assert.equal(textResponse.bodyAsString(), "hello");

  const jsonResponse = new StubResponse();
  sendResponse(jsonResponse.asFrameworkResponse(), { ok: true });
  assert.equal(
    jsonResponse.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  assert.equal(jsonResponse.bodyAsString(), JSON.stringify({ ok: true }));

  const binaryResponse = new StubResponse();
  const payload = new Uint8Array([1, 2, 3]);
  sendResponse(binaryResponse.asFrameworkResponse(), payload);
  assert.deepEqual(binaryResponse.bodyChunks[0], payload);
});

test("sendResponse preserves explicit headers and existing status codes, and skips ended responses", (): void => {
  const customTypeResponse = new StubResponse();
  customTypeResponse.setHeader("content-type", "application/custom");
  sendResponse(customTypeResponse.asFrameworkResponse(), { ok: true });
  assert.equal(
    customTypeResponse.headers.get("content-type"),
    "application/custom",
  );

  const acceptedResponse = new StubResponse();
  acceptedResponse.statusCode = 202;
  sendResponse(acceptedResponse.asFrameworkResponse(), undefined);
  assert.equal(acceptedResponse.statusCode, 202);

  const endedResponse = new StubResponse();
  endedResponse.writableEnded = true;
  sendResponse(endedResponse.asFrameworkResponse(), "ignored");
  assert.equal(endedResponse.bodyChunks.length, 0);
});
