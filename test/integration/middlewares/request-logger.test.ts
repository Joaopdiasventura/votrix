import assert from "node:assert/strict";
import test from "node:test";
import { createRequestLoggerMiddleware } from "../../../src/middlewares/request-logger.ts";
import { StubRequest, StubResponse } from "../../../test-support/fake-http.ts";
import { LoggerRecorder } from "../../../test-support/logger-recorder.ts";

test("createRequestLoggerMiddleware records info, warn, and error levels from completed responses", async (): Promise<void> => {
  const logger = new LoggerRecorder();
  const middleware = createRequestLoggerMiddleware({ logger });

  const infoRequest = new StubRequest({ method: "GET", url: "/ok" });
  const infoResponse = new StubResponse();
  await middleware(
    infoRequest.asFrameworkRequest(),
    infoResponse.asFrameworkResponse(),
    async () => undefined,
  );
  infoResponse.emit("finish");

  const warnRequest = new StubRequest({ method: "GET", url: "/missing" });
  const warnResponse = new StubResponse();
  warnResponse.statusCode = 404;
  await middleware(
    warnRequest.asFrameworkRequest(),
    warnResponse.asFrameworkResponse(),
    async () => undefined,
  );
  warnResponse.emit("finish");

  const errorRequest = new StubRequest({ method: "GET", url: "/boom" });
  const errorResponse = new StubResponse();
  errorResponse.statusCode = 500;
  await middleware(
    errorRequest.asFrameworkRequest(),
    errorResponse.asFrameworkResponse(),
    async () => undefined,
  );
  errorResponse.emit("finish");

  assert.deepEqual(
    logger.entries.map((entry) => ({
      level: entry.level,
      message: entry.message,
    })),
    [
      { level: "INFO", message: "request_completed" },
      { level: "WARN", message: "request_completed" },
      { level: "ERROR", message: "request_completed" },
    ],
  );
});

test("createRequestLoggerMiddleware records aborted requests without changing request flow", async (): Promise<void> => {
  const logger = new LoggerRecorder();
  const middleware = createRequestLoggerMiddleware({ logger });
  const request = new StubRequest({ method: "GET", url: "/stream" });
  const response = new StubResponse();
  let nextCalls = 0;

  await middleware(
    request.asFrameworkRequest(),
    response.asFrameworkResponse(),
    async () => {
      nextCalls++;
    },
  );

  response.emit("close");

  assert.equal(nextCalls, 1);
  assert.deepEqual(
    logger.entries.map((entry) => entry.message),
    ["request_aborted"],
  );
});
