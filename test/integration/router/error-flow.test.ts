import assert from "node:assert/strict";
import test from "node:test";
import { Router } from "../../../src/router.ts";
import type {
  FrameworkRequest,
  FrameworkResponse,
  NextFunction,
} from "../../../src/types.ts";
import { LoggerRecorder } from "../../../test-support/logger-recorder.ts";
import { startRouter } from "../../../test-support/http.ts";

test("Router sends middleware and handler failures through error middleware in order", async (t): Promise<void> => {
  const router = new Router();
  const steps: string[] = [];

  router.use(
    (_req: FrameworkRequest, _res: FrameworkResponse, next: NextFunction) => {
      steps.push("middleware-1");
      return next(new Error("middleware boom"));
    },
  );
  router.use(
    (_req: FrameworkRequest, _res: FrameworkResponse, next: NextFunction) => {
      steps.push("middleware-2");
      return next();
    },
  );
  router.use(
    (
      _req: FrameworkRequest,
      _res: FrameworkResponse,
      next: NextFunction,
      error,
    ) => {
      steps.push(`error-1:${error.message}`);
      return next(
        error.message == "middleware boom" ? new Error("handler boom") : error,
      );
    },
  );
  router.use((_req, res, _next, error) => {
    steps.push(`error-2:${error.message}`);
    res.statusCode = 500;
    res.end(error.message);
  });

  const { baseUrl } = await startRouter(t, router);
  const response = await fetch(`${baseUrl}/anything`);

  assert.equal(response.status, 500);
  assert.equal(await response.text(), "handler boom");
  assert.deepEqual(steps, [
    "middleware-1",
    "error-1:middleware boom",
    "error-2:handler boom",
  ]);
});

test("Router normalizes thrown values and supports next(error) from handlers", async (t): Promise<void> => {
  const router = new Router();

  router.get("/throw-string", () => {
    throw "string failure";
  });
  router.get("/delegate", async (_req, _res, next: NextFunction) => {
    await next(new Error("delegated failure"));
    return undefined;
  });
  router.use((_req, res, _next, error) => {
    res.statusCode = 502;
    res.end(error.message);
  });

  const { baseUrl } = await startRouter(t, router);

  const thrownResponse = await fetch(`${baseUrl}/throw-string`);
  const delegatedResponse = await fetch(`${baseUrl}/delegate`);

  assert.equal(thrownResponse.status, 502);
  assert.equal(await thrownResponse.text(), "string failure");
  assert.equal(delegatedResponse.status, 502);
  assert.equal(await delegatedResponse.text(), "delegated failure");
});

test("Router falls back to 500 and logs when errors remain unhandled", async (t): Promise<void> => {
  const logger = new LoggerRecorder();
  const router = new Router({ logger });

  router.get("/boom", () => {
    throw new Error("fatal");
  });

  const { baseUrl } = await startRouter(t, router);
  const response = await fetch(`${baseUrl}/boom`);

  assert.equal(response.status, 500);
  assert.equal(await response.text(), "Internal Server Error: fatal");
  assert.equal(
    logger.entries.some((entry) => entry.message == "unhandled_request_error"),
    true,
  );
});

test("Router normalizes non-Error values thrown by error middleware", async (t): Promise<void> => {
  const router = new Router();

  router.get("/boom", () => {
    throw new Error("original failure");
  });
  router.use(() => {
    throw "error middleware failure";
  });
  router.use((_req, res, _next, error) => {
    res.statusCode = 503;
    res.end(error.message);
  });

  const { baseUrl } = await startRouter(t, router);
  const response = await fetch(`${baseUrl}/boom`);

  assert.equal(response.status, 503);
  assert.equal(await response.text(), "error middleware failure");
});

test("Router sends returned responses from next-capable handlers that do not delegate", async (t): Promise<void> => {
  const router = new Router();

  router.get("/returned", () => ({ mode: "returned" }));

  const { baseUrl } = await startRouter(t, router);
  const response = await fetch(`${baseUrl}/returned`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { mode: "returned" });
});
