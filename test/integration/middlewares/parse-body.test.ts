import assert from "node:assert/strict";
import test from "node:test";
import { App } from "../../../src/app.ts";
import { createParseBodyMiddleware } from "../../../src/middlewares/parse-body.ts";
import { startApp } from "../../../test-support/http.ts";
import { StubRequest, StubResponse } from "../../../test-support/fake-http.ts";
import { LoggerRecorder } from "../../../test-support/logger-recorder.ts";

test("createParseBodyMiddleware parses single-chunk and multi-chunk JSON payloads", async (): Promise<void> => {
  const singleRequest = new StubRequest({ method: "POST", url: "/single" });
  singleRequest.headers["content-length"] = "14";
  const singleResponse = new StubResponse();
  const singleMiddleware = createParseBodyMiddleware();
  let singleNextCalls = 0;

  void singleMiddleware(
    singleRequest.asFrameworkRequest(),
    singleResponse.asFrameworkResponse(),
    async () => {
      singleNextCalls++;
    },
  );

  singleRequest.emit("data", Buffer.from('{"name":"Ana"}'));
  singleRequest.emit("end");
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(singleRequest.body, { name: "Ana" });
  assert.equal(singleNextCalls, 1);

  const multiRequest = new StubRequest({ method: "POST", url: "/multi" });
  multiRequest.headers["transfer-encoding"] = "chunked";
  const multiResponse = new StubResponse();
  const multiMiddleware = createParseBodyMiddleware();
  let multiNextCalls = 0;

  void multiMiddleware(
    multiRequest.asFrameworkRequest(),
    multiResponse.asFrameworkResponse(),
    async () => {
      multiNextCalls++;
    },
  );

  multiRequest.emit("data", Buffer.from('{"name":"Vo'));
  multiRequest.emit("data", Buffer.from('trix"}'));
  multiRequest.emit("end");
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(multiRequest.body, { name: "Votrix" });
  assert.equal(multiNextCalls, 1);
});

test("createParseBodyMiddleware skips GET, DELETE, and requests without body headers", async (): Promise<void> => {
  const middleware = createParseBodyMiddleware();

  for (const request of [
    new StubRequest({ method: "GET", url: "/health" }),
    new StubRequest({ method: "DELETE", url: "/users/1" }),
    new StubRequest({ method: "POST", url: "/users" }),
  ]) {
    const response = new StubResponse();
    let nextCalled = false;

    await middleware(
      request.asFrameworkRequest(),
      response.asFrameworkResponse(),
      async () => {
        nextCalled = true;
      },
    );

    assert.equal(nextCalled, true);
    assert.equal(request.body, undefined);
  }
});

test("createParseBodyMiddleware returns 400 for invalid JSON before handlers run", async (t): Promise<void> => {
  const app = new App({ enableRequestLogging: false });
  let handlerCalls = 0;

  app.post("/users", () => {
    handlerCalls++;
    return { ok: true };
  });

  const { baseUrl } = await startApp(t, app);
  const response = await fetch(`${baseUrl}/users`, {
    body: "{invalid",
    headers: { "content-type": "application/json" },
    method: "POST",
  });

  assert.equal(response.status, 400);
  assert.equal(await response.text(), "Invalid JSON");
  assert.equal(handlerCalls, 0);
});

test("createParseBodyMiddleware logs invalid JSON and forwards request stream errors", async (): Promise<void> => {
  const logger = new LoggerRecorder();
  const middleware = createParseBodyMiddleware({ logger });

  const invalidRequest = new StubRequest({ method: "POST", url: "/users" });
  invalidRequest.headers["content-length"] = "8";
  const invalidResponse = new StubResponse();

  void middleware(
    invalidRequest.asFrameworkRequest(),
    invalidResponse.asFrameworkResponse(),
    async () => undefined,
  );

  invalidRequest.emit("data", Buffer.from("{invalid"));
  invalidRequest.emit("end");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(invalidResponse.statusCode, 400);
  assert.equal(invalidResponse.bodyAsString(), "Invalid JSON");
  assert.equal(logger.entries[0]?.message, "invalid_json_body");

  const errorRequest = new StubRequest({ method: "POST", url: "/users" });
  errorRequest.headers["content-length"] = "1";
  const errorResponse = new StubResponse();
  let forwardedError: Error | undefined;

  void middleware(
    errorRequest.asFrameworkRequest(),
    errorResponse.asFrameworkResponse(),
    async (error?: Error) => {
      forwardedError = error;
    },
  );

  errorRequest.emit("error", new Error("stream failed"));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(forwardedError?.message, "stream failed");
});

test("createParseBodyMiddleware treats declared-but-empty bodies as undefined", async (): Promise<void> => {
  const middleware = createParseBodyMiddleware();

  const emptyStreamRequest = new StubRequest({
    method: "POST",
    url: "/empty-stream",
  });
  emptyStreamRequest.headers["content-length"] = "1";
  const emptyStreamResponse = new StubResponse();
  let emptyStreamNextCalls = 0;

  void middleware(
    emptyStreamRequest.asFrameworkRequest(),
    emptyStreamResponse.asFrameworkResponse(),
    async () => {
      emptyStreamNextCalls++;
    },
  );

  emptyStreamRequest.emit("end");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(emptyStreamRequest.body, undefined);
  assert.equal(emptyStreamNextCalls, 1);

  const emptyChunkRequest = new StubRequest({
    method: "POST",
    url: "/empty-chunk",
  });
  emptyChunkRequest.headers["transfer-encoding"] = "chunked";
  const emptyChunkResponse = new StubResponse();
  let emptyChunkNextCalls = 0;

  void middleware(
    emptyChunkRequest.asFrameworkRequest(),
    emptyChunkResponse.asFrameworkResponse(),
    async () => {
      emptyChunkNextCalls++;
    },
  );

  emptyChunkRequest.emit("data", "");
  emptyChunkRequest.emit("end");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(emptyChunkRequest.body, undefined);
  assert.equal(emptyChunkNextCalls, 1);
});
