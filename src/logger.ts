import { appendFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export type LogLevel = "INFO" | "WARN" | "ERROR";

export type LogContext = Record<string, unknown>;

export interface LoggerLike {
  error(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  drain?(): Promise<void>;
}

export interface AsyncLoggerOptions {
  clock?: () => Date;
  console?: Pick<Console, "error" | "log" | "warn">;
  enableConsole?: boolean;
  filePath?: string;
  flushIntervalMs?: number;
  maxBatchSize?: number;
  maxQueueSize?: number;
}

interface SerializedLogEntry {
  context?: LogContext;
  level: LogLevel;
  message: string;
  timestamp: string;
}

const ANSI_RESET = "\u001b[0m";
const ANSI_DIM = "\u001b[2m";
const ANSI_CYAN = "\u001b[36m";
const ANSI_YELLOW = "\u001b[33m";
const ANSI_RED = "\u001b[31m";
const ANSI_GRAY = "\u001b[90m";

export class AsyncLogger implements LoggerLike {
  private readonly clock: () => Date;
  private readonly console: Pick<Console, "error" | "log" | "warn">;
  private readonly enableConsole: boolean;
  private readonly filePath: string;
  private readonly flushIntervalMs: number;
  private readonly maxBatchSize: number;
  private readonly maxQueueSize: number;
  private readonly queue: string[] = [];
  private droppedEntries = 0;
  private isFlushing = false;
  private flushTimer?: NodeJS.Timeout;

  public constructor(options: AsyncLoggerOptions = {}) {
    this.clock = options.clock ?? ((): Date => new Date());
    this.console = options.console ?? globalThis.console;
    this.enableConsole = options.enableConsole ?? true;
    this.filePath = resolve(options.filePath ?? "logs/app.log");
    this.flushIntervalMs = options.flushIntervalMs ?? 250;
    this.maxBatchSize = options.maxBatchSize ?? 100;
    this.maxQueueSize = options.maxQueueSize ?? 5000;
  }

  public info(message: string, context?: LogContext): void {
    this.enqueue("INFO", message, context);
  }

  public warn(message: string, context?: LogContext): void {
    this.enqueue("WARN", message, context);
  }

  public error(message: string, context?: LogContext): void {
    this.enqueue("ERROR", message, context);
  }

  public async drain(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }

    while (this.queue.length > 0 || this.isFlushing) {
      await this.flush();

      if (this.isFlushing)
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
    }
  }

  private enqueue(
    level: LogLevel,
    message: string,
    context?: LogContext,
  ): void {
    if (this.enableConsole) this.writeToConsole(level, message, context);

    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
      this.droppedEntries++;
    }

    this.queue.push(this.serialize(level, message, context));

    if (this.queue.length >= this.maxBatchSize) {
      void this.flush();
      return;
    }

    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;

    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      void this.flush();
    }, this.flushIntervalMs);

    this.flushTimer.unref?.();
  }

  private serialize(
    level: LogLevel,
    message: string,
    context?: LogContext,
  ): string {
    const entry: SerializedLogEntry = {
      timestamp: this.clock().toISOString(),
      level,
      message,
    };

    if (context && Object.keys(context).length > 0) entry.context = context;

    return `${JSON.stringify(entry)}\n`;
  }

  private async flush(): Promise<void> {
    if (this.isFlushing || this.queue.length == 0) return;

    this.isFlushing = true;
    const batch = this.queue.splice(0, this.maxBatchSize);

    if (this.droppedEntries > 0) {
      batch.unshift(
        this.serialize("WARN", "logger_queue_overflow", {
          droppedEntries: this.droppedEntries,
        }),
      );
      this.droppedEntries = 0;
    }

    try {
      await mkdir(dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, batch.join(""), "utf8");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      this.console.error(`Logger flush failed: ${message}`);
    } finally {
      this.isFlushing = false;

      if (this.queue.length > 0) this.scheduleFlush();
    }
  }

  private writeToConsole(
    level: LogLevel,
    message: string,
    context?: LogContext,
  ): void {
    const timestamp = this.clock().toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const baseMessage = `${ANSI_DIM}${timestamp}${ANSI_RESET} ${this.colorizeLevel(level)} ${this.humanizeMessage(message)}`;
    const formattedMessage = this.formatConsoleMessage(baseMessage, context);

    if (level == "ERROR") {
      this.console.error(formattedMessage);
      return;
    }

    if (level == "WARN") {
      this.console.warn(formattedMessage);
      return;
    }

    this.console.log(formattedMessage);
  }

  private colorizeLevel(level: LogLevel): string {
    const colors: Record<LogLevel, string> = {
      INFO: ANSI_CYAN,
      WARN: ANSI_YELLOW,
      ERROR: ANSI_RED,
    };

    return `${colors[level]}${level.padEnd(5)}${ANSI_RESET}`;
  }

  private humanizeMessage(message: string): string {
    return message
      .split("_")
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(" ");
  }

  private formatConsoleMessage(
    baseMessage: string,
    context?: LogContext,
  ): string {
    if (!context || Object.keys(context).length == 0) return baseMessage;

    const summary = this.buildSummary(context);
    if (!summary) return `${baseMessage}\n${this.prettyContext(context)}`;

    return `${baseMessage} ${ANSI_GRAY}${summary}${ANSI_RESET}\n${this.prettyContext(context)}`;
  }

  private buildSummary(context: LogContext): string | undefined {
    if ("method" in context && "path" in context) {
      const method = this.formatInlineValue(context.method);
      const path = this.formatInlineValue(context.path);
      const statusCode =
        "statusCode" in context
          ? ` -> ${this.formatInlineValue(context.statusCode)}`
          : "";
      const durationMs =
        "durationMs" in context
          ? ` (${this.formatInlineValue(context.durationMs)} ms)`
          : "";

      return `${method} ${path}${statusCode}${durationMs}`;
    }

    if ("url" in context) return this.formatInlineValue(context.url);

    return undefined;
  }

  private formatInlineValue(value: unknown): string {
    if (typeof value == "string") return value;
    if (
      typeof value == "number" ||
      typeof value == "boolean" ||
      typeof value == "bigint"
    )
      return value.toString();
    if (value == null) return "null";

    return JSON.stringify(value) ?? Object.prototype.toString.call(value);
  }

  private prettyContext(context: LogContext): string {
    const lines = Object.entries(context).map(([key, value]) => {
      const formattedValue = this.formatContextValue(value);

      return `${ANSI_GRAY}  ${key}:${ANSI_RESET} ${formattedValue}`;
    });

    return lines.join("\n");
  }

  private formatContextValue(value: unknown): string {
    if (typeof value == "string") return value;
    if (
      typeof value == "number" ||
      typeof value == "boolean" ||
      typeof value == "bigint"
    )
      return value.toString();
    if (value == null) return "null";

    return (
      JSON.stringify(value, null, 2) ?? Object.prototype.toString.call(value)
    );
  }
}
