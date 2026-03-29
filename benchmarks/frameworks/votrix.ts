import { App } from "../../src/app.ts";
import {
  createBenchLogger,
  getBenchProcessConfig,
  registerShutdown,
  startProcessMetricsReporter,
} from "./shared.ts";

const config = getBenchProcessConfig(3100);
const logger = createBenchLogger(config.logPath);
const stopReporter = startProcessMetricsReporter(config.metricsIntervalMs);

const app = new App({
  enableRequestLogging: false,
  logger,
});

app.get("/health", () => ({
  status: "ok",
}));

app.get("/users/:id", (req) => ({
  active: req.query.active ?? "false",
  id: req.params.id,
  role: "user",
}));

app.post("/users", (req, res) => {
  res.statusCode = 201;

  return {
    created: true,
    user: req.body,
  };
});

app.post("/users/bulk", (req) => {
  const payload = req.body as {
    source: string;
    users: Array<{ age: number; id: number }>;
  };

  return {
    acceptedIds: payload.users.map((user) => user.id),
    count: payload.users.length,
    source: payload.source,
    totalAge: payload.users.reduce((total, user) => total + user.age, 0),
  };
});

await app.listen(config.port, config.host);

registerShutdown(async () => {
  stopReporter();
  await app.close();
});
