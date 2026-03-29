import Fastify from "fastify";
import {
  createBenchLogger,
  getBenchProcessConfig,
  registerShutdown,
  startProcessMetricsReporter,
} from "./shared.ts";

const config = getBenchProcessConfig(3101);
const logger = createBenchLogger(config.logPath);
const stopReporter = startProcessMetricsReporter(config.metricsIntervalMs);

const app = Fastify({
  logger: false,
});

app.get("/health", () => ({
  status: "ok",
}));

app.get("/users/:id", (request) => ({
  active: (request.query as { active?: string }).active ?? "false",
  id: (request.params as { id: string }).id,
  role: "user",
}));

app.post("/users", (request, reply) => {
  reply.code(201);

  return {
    created: true,
    user: request.body,
  };
});

app.post("/users/bulk", (request) => {
  const payload = request.body as {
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

await app.listen({
  host: config.host,
  port: config.port,
});

logger.info("server_started", {
  hostName: config.host,
  port: config.port,
  url: `http://${config.host}:${config.port}/`,
});

registerShutdown(async () => {
  stopReporter();
  await app.close();
  await logger.drain();
});
