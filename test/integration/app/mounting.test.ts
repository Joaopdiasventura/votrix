import assert from "node:assert/strict";
import test from "node:test";
import { App } from "../../../src/app.ts";
import { Router, kMountRouter } from "../../../src/router.ts";
import type {
  FrameworkRequest,
  FrameworkResponse,
  NextFunction,
} from "../../../src/types.ts";
import { startApp } from "../../../test-support/http.ts";

test("App.mount serves mounted routes and falls through to app routes when there is no match", async (t): Promise<void> => {
  const app = new App({ enableRequestLogging: false });
  const router = new Router();
  const steps: string[] = [];

  app.use(
    (_req: FrameworkRequest, _res: FrameworkResponse, next: NextFunction) => {
      steps.push("before-mount");
      return next();
    },
  );

  router.get("/users/:id", (req) => {
    steps.push(`mounted:${req.params.id}`);
    return { source: "mounted" };
  });

  app.mount(router);
  app.get("/fallback", () => {
    steps.push("app-route");
    return { source: "app" };
  });

  const { baseUrl } = await startApp(t, app);

  const mountedResponse = await fetch(`${baseUrl}/users/7`);
  assert.equal(mountedResponse.status, 200);
  assert.deepEqual(await mountedResponse.json(), { source: "mounted" });
  assert.deepEqual(steps, ["before-mount", "mounted:7"]);

  steps.length = 0;

  const fallbackResponse = await fetch(`${baseUrl}/fallback`);
  assert.equal(fallbackResponse.status, 200);
  assert.deepEqual(await fallbackResponse.json(), { source: "app" });
  assert.deepEqual(steps, ["before-mount", "app-route"]);

  steps.length = 0;

  const missingResponse = await fetch(`${baseUrl}/missing`);
  assert.equal(missingResponse.status, 404);
  assert.equal(await missingResponse.text(), "Not Found");
  assert.deepEqual(steps, ["before-mount"]);
});

test("App.mount bubbles mounted-router errors into app error middleware", async (t): Promise<void> => {
  const app = new App({ enableRequestLogging: false });
  const router = new Router();

  router.get("/boom", async (_req, _res, next) => {
    await next(new Error("mounted failure"));
    return undefined;
  });

  app.mount(router);
  app.use((_req, res, _next, error) => {
    res.statusCode = 502;
    res.end(`handled:${error.message}`);
  });

  const { baseUrl } = await startApp(t, app);
  const response = await fetch(`${baseUrl}/boom`);

  assert.equal(response.status, 502);
  assert.equal(await response.text(), "handled:mounted failure");
});

test("App.mount falls through for synchronous misses and stops when the mounted router already ended the response", async (t): Promise<void> => {
  const app = new App({ enableRequestLogging: false });
  const router = new Router();
  const steps: string[] = [];

  router[kMountRouter] = ((req, res) => {
    if (req.url == "/ended") {
      steps.push("mounted-ended");
      res.statusCode = 204;
      res.end();
      return false;
    }

    steps.push("mounted-miss");
    return false;
  }) as Router[typeof kMountRouter];

  app.mount(router);
  app.get("/fallback", () => {
    steps.push("app-fallback");
    return { source: "app" };
  });

  const { baseUrl } = await startApp(t, app);

  const fallbackResponse = await fetch(`${baseUrl}/fallback`);
  assert.equal(fallbackResponse.status, 200);
  assert.deepEqual(await fallbackResponse.json(), { source: "app" });
  assert.deepEqual(steps, ["mounted-miss", "app-fallback"]);

  steps.length = 0;

  const endedResponse = await fetch(`${baseUrl}/ended`);
  assert.equal(endedResponse.status, 204);
  assert.equal(await endedResponse.text(), "");
  assert.deepEqual(steps, ["mounted-ended"]);
});
