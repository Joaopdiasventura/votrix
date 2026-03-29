import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AsyncLogger } from "../../../src/logger.ts";

function createConsoleSink(): {
  error: string[];
  log: string[];
  warn: string[];
} {
  return {
    error: [],
    log: [],
    warn: [],
  };
}

test("AsyncLogger writes formatted console output and flushes entries to disk", async (): Promise<void> => {
  const tempDir = await mkdtemp(join(tmpdir(), "votrix-logger-"));
  const sink = createConsoleSink();
  const logger = new AsyncLogger({
    clock: () => new Date("2026-03-29T12:34:56.000Z"),
    console: {
      error: (message: string) => {
        sink.error.push(message);
      },
      log: (message: string) => {
        sink.log.push(message);
      },
      warn: (message: string) => {
        sink.warn.push(message);
      },
    },
    filePath: join(tempDir, "app.log"),
    flushIntervalMs: 1,
    maxBatchSize: 1,
  });

  logger.info("server_started", { url: "http://127.0.0.1:3000/" });
  logger.warn("request_completed", {
    durationMs: 2.5,
    method: "GET",
    path: "/health",
    statusCode: 404,
  });
  logger.error("unhandled_request_error", { errorMessage: "boom" });

  await logger.drain();

  const fileContents = await readFile(join(tempDir, "app.log"), "utf8");

  assert.equal(sink.log.length, 1);
  assert.equal(sink.warn.length, 1);
  assert.equal(sink.error.length, 1);
  assert.match(sink.log[0] ?? "", /Server Started/);
  assert.match(sink.warn[0] ?? "", /GET \/health -> 404/);
  assert.match(fileContents, /"message":"server_started"/);
  assert.match(fileContents, /"message":"request_completed"/);
  assert.match(fileContents, /"message":"unhandled_request_error"/);
});

test("AsyncLogger emits queue overflow entries and reports flush failures", async (): Promise<void> => {
  const overflowDir = await mkdtemp(join(tmpdir(), "votrix-logger-overflow-"));
  const overflowLogger = new AsyncLogger({
    enableConsole: false,
    filePath: join(overflowDir, "app.log"),
    flushIntervalMs: 1_000,
    maxBatchSize: 10,
    maxQueueSize: 1,
  });

  overflowLogger.info("first_entry");
  overflowLogger.info("second_entry");
  await overflowLogger.drain();

  const overflowFile = await readFile(join(overflowDir, "app.log"), "utf8");
  assert.doesNotMatch(overflowFile, /first_entry/);
  assert.match(overflowFile, /logger_queue_overflow/);
  assert.match(overflowFile, /second_entry/);

  const sink = createConsoleSink();
  const failingLogger = new AsyncLogger({
    clock: () => new Date("2026-03-29T12:34:56.000Z"),
    console: {
      error: (message: string) => {
        sink.error.push(message);
      },
      log: (message: string) => {
        sink.log.push(message);
      },
      warn: (message: string) => {
        sink.warn.push(message);
      },
    },
    filePath: overflowDir,
    flushIntervalMs: 1,
    maxBatchSize: 1,
  });

  failingLogger.info("custom_event", { detail: null, url: null });
  await failingLogger.drain();

  assert.match(sink.log[0] ?? "", /Custom Event/);
  assert.match(sink.log[0] ?? "", /null/);
  assert.match(sink.error[0] ?? "", /Logger flush failed/);
});

test("AsyncLogger formats non-serializable symbol values without crashing", async (): Promise<void> => {
  const tempDir = await mkdtemp(join(tmpdir(), "votrix-logger-symbols-"));
  const sink = createConsoleSink();
  const logger = new AsyncLogger({
    clock: () => new Date("2026-03-29T12:34:56.000Z"),
    console: {
      error: (message: string) => {
        sink.error.push(message);
      },
      log: (message: string) => {
        sink.log.push(message);
      },
      warn: (message: string) => {
        sink.warn.push(message);
      },
    },
    filePath: join(tempDir, "app.log"),
    flushIntervalMs: 1,
    maxBatchSize: 1,
  });

  logger.info("symbol_summary", { url: Symbol("route") as unknown as string });
  logger.info("symbol_detail", { detail: Symbol("meta") });
  await logger.drain();

  assert.equal(sink.log.length, 2);
  assert.match(sink.log[0] ?? "", /\[object Symbol\]/);
  assert.match(sink.log[1] ?? "", /\[object Symbol\]/);
  assert.equal(sink.error.length, 0);
});
