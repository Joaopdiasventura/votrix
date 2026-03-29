import process from "node:process";
import { AsyncLogger } from "../../src/logger.ts";

export interface BenchProcessConfig {
  host: string;
  logPath: string;
  metricsIntervalMs: number;
  port: number;
}

type ShutdownHandler = () => Promise<void>;

interface MetricsMessage {
  sample: {
    cpuSystemMicros: number;
    cpuUserMicros: number;
    heapUsedBytes: number;
    rssBytes: number;
    timestamp: number;
  };
  type: "process-metrics";
}

function sendMessage(message: MetricsMessage): void {
  if (typeof process.send != "function") return;

  process.send(message);
}

export function getBenchProcessConfig(defaultPort: number): BenchProcessConfig {
  return {
    host: process.env.HOST ?? "127.0.0.1",
    logPath:
      process.env.LOG_PATH ??
      `./logs/bench-${process.env.FRAMEWORK_NAME ?? "app"}.log`,
    metricsIntervalMs: Number(process.env.BENCH_METRICS_INTERVAL_MS ?? 250),
    port: Number(process.env.PORT ?? defaultPort),
  };
}

export function createBenchLogger(logPath: string): AsyncLogger {
  return new AsyncLogger({
    enableConsole: false,
    filePath: logPath,
  });
}

export function startProcessMetricsReporter(intervalMs: number): () => void {
  const timer = setInterval(() => {
    const cpuUsage = process.cpuUsage();
    const memoryUsage = process.memoryUsage();

    sendMessage({
      sample: {
        cpuSystemMicros: cpuUsage.system,
        cpuUserMicros: cpuUsage.user,
        heapUsedBytes: memoryUsage.heapUsed,
        rssBytes: memoryUsage.rss,
        timestamp: Date.now(),
      },
      type: "process-metrics",
    });
  }, intervalMs);

  timer.unref?.();

  return () => {
    clearInterval(timer);
  };
}

export function registerShutdown(handler: ShutdownHandler): void {
  let shuttingDown = false;

  const close = (exitCode: number): void => {
    if (shuttingDown) return;
    shuttingDown = true;

    void handler().finally(() => {
      process.exit(exitCode);
    });
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      close(0);
    });
  }

  process.once("disconnect", () => {
    close(0);
  });
}
