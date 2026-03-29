import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { App } from "../../../src/app.ts";
import type {
  FrameworkRequest,
  FrameworkResponse,
  NextFunction,
} from "../../../src/types.ts";
import { LoggerRecorder } from "../../../test-support/logger-recorder.ts";
import { startApp } from "../../../test-support/http.ts";

test("App serves routes across all verb helpers and reuses the active server", async (t): Promise<void> => {
  const app = new App({
    enableRequestLogging: false,
    middlewares: [
      (_req: FrameworkRequest, res: FrameworkResponse, next: NextFunction) => {
        res.setHeader("x-suite", "native-node");
        return next();
      },
    ],
  });

  app.get("/health", () => ({ method: "GET" }));
  app.post("/users", (req, res) => {
    res.statusCode = 201;
    return { body: req.body, method: "POST" };
  });
  app.patch("/users/:id", (req) => ({ id: req.params.id, method: "PATCH" }));
  app.put("/users/:id", (req) => ({ id: req.params.id, method: "PUT" }));
  app.delete("/users/:id", (req) => ({ id: req.params.id, method: "DELETE" }));

  const { baseUrl, server } = await startApp(t, app);
  const sameServer = await app.listen(0, "127.0.0.1");

  assert.equal(app.getServer(), server);
  assert.equal(sameServer, server);

  const healthResponse = await fetch(`${baseUrl}/health`);
  const postResponse = await fetch(`${baseUrl}/users`, {
    body: JSON.stringify({ name: "Ana" }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  const patchResponse = await fetch(`${baseUrl}/users/1`, { method: "PATCH" });
  const putResponse = await fetch(`${baseUrl}/users/2`, { method: "PUT" });
  const deleteResponse = await fetch(`${baseUrl}/users/3`, {
    method: "DELETE",
  });

  assert.equal(
    ((await healthResponse.json()) as { method: string }).method,
    "GET",
  );
  assert.equal(postResponse.status, 201);
  assert.deepEqual(
    (await postResponse.json()) as { body: { name: string }; method: string },
    {
      body: { name: "Ana" },
      method: "POST",
    },
  );
  assert.deepEqual(
    (await patchResponse.json()) as { id: string; method: string },
    { id: "1", method: "PATCH" },
  );
  assert.deepEqual(
    (await putResponse.json()) as { id: string; method: string },
    { id: "2", method: "PUT" },
  );
  assert.deepEqual(
    (await deleteResponse.json()) as { id: string; method: string },
    { id: "3", method: "DELETE" },
  );
  assert.equal(healthResponse.headers.get("x-suite"), "native-node");
});

test("App installs request logging and body parsing by default", async (t): Promise<void> => {
  const logger = new LoggerRecorder();
  const app = new App({ logger });

  app.post("/echo", (req) => req.body as Record<string, unknown>);

  const { baseUrl } = await startApp(t, app);
  const response = await fetch(`${baseUrl}/echo`, {
    body: JSON.stringify({ name: "Votrix" }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { name: "Votrix" });
  assert.equal(
    logger.entries.some((entry) => entry.message == "server_started"),
    true,
  );
  assert.equal(
    logger.entries.some((entry) => entry.message == "request_completed"),
    true,
  );
});

test("App can disable the default body parser", async (t): Promise<void> => {
  const app = new App({ enableBodyParser: false, enableRequestLogging: false });
  app.post("/inspect", (req) => ({ body: req.body ?? null }));

  const { baseUrl } = await startApp(t, app);
  const response = await fetch(`${baseUrl}/inspect`, {
    body: JSON.stringify({ ignored: true }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

  assert.deepEqual(await response.json(), { body: null });
});

test("App.close drains the logger even when no server was started", async (): Promise<void> => {
  const logger = new LoggerRecorder();
  const app = new App({ logger });

  await app.close();

  assert.equal(logger.drained, true);
});

test("App propagates listen and close failures", async (): Promise<void> => {
  const occupiedServer = createServer((_req, res) => {
    res.end("busy");
  });
  await new Promise<void>((resolve) => {
    occupiedServer.listen(0, "127.0.0.1", resolve);
  });

  const address = occupiedServer.address();
  if (typeof address != "object" || address == null)
    throw new Error("Occupied server address unavailable");

  const app = new App();
  await assert.rejects(
    app.listen(address.port, "127.0.0.1"),
    /EADDRINUSE|listen/i,
  );

  const closeApp = new App();
  await closeApp.listen(0, "127.0.0.1");
  const server = closeApp.getServer();

  if (!server) throw new Error("Server unavailable");

  const originalClose = server.close.bind(server);
  server.close = ((callback?: (error?: Error) => void) => {
    callback?.(new Error("close failed"));
    return server;
  }) as typeof server.close;

  await assert.rejects(closeApp.close(), /close failed/);

  server.close = originalClose;
  await closeApp.close();

  await new Promise<void>((resolve, reject) => {
    occupiedServer.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
});
