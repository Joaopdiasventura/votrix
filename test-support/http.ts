import { createServer, type Server } from "node:http";
import type { TestContext } from "node:test";
import { App } from "../src/app.ts";
import { Router } from "../src/router.ts";

function getBaseUrl(server: Server): string {
  const address = server.address();

  if (typeof address != "object" || address == null)
    throw new Error("Server address unavailable");

  return `http://127.0.0.1:${address.port}`;
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

export async function startApp(
  t: TestContext,
  app: App,
): Promise<{ baseUrl: string; server: Server }> {
  const server = await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
  });

  return {
    baseUrl: getBaseUrl(server),
    server,
  };
}

export async function startRouter(
  t: TestContext,
  router: Router,
): Promise<{ baseUrl: string; server: Server }> {
  const server = createServer((req, res) => {
    void router.handleRequest(req, res);
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, "127.0.0.1", (error?: Error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });

  t.after(async () => {
    if (!server.listening) return;
    await closeServer(server);
  });

  return {
    baseUrl: getBaseUrl(server),
    server,
  };
}
