import express from "express";
import { createServer } from "node:http";
import {
  createBenchLogger,
  getBenchProcessConfig,
  registerShutdown,
  startProcessMetricsReporter,
} from "./shared.ts";

const config = getBenchProcessConfig(3102);
const logger = createBenchLogger(config.logPath);
const stopReporter = startProcessMetricsReporter(config.metricsIntervalMs);

const app = express();

app.disable("x-powered-by");
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
  });
});

app.get("/users/:id", (req, res) => {
  res.json({
    active: typeof req.query.active == "string" ? req.query.active : "false",
    id: req.params.id,
    role: "user",
  });
});

app.post("/users", (req, res) => {
  res.status(201).json({
    created: true,
    user: req.body,
  });
});

app.post("/users/bulk", (req, res) => {
  const payload = req.body as {
    source: string;
    users: Array<{ age: number; id: number }>;
  };

  res.json({
    acceptedIds: payload.users.map((user) => user.id),
    count: payload.users.length,
    source: payload.source,
    totalAge: payload.users.reduce((total, user) => total + user.age, 0),
  });
});

const server = createServer(app);

await new Promise<void>((resolve) => {
  server.listen(config.port, config.host, resolve);
});

logger.info("server_started", {
  hostName: config.host,
  port: config.port,
  url: `http://${config.host}:${config.port}/`,
});

registerShutdown(async () => {
  stopReporter();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
  await logger.drain();
});
