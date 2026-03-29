import type { LogContext, LoggerLike } from "../src/logger.ts";

export interface RecordedLogEntry {
  context?: LogContext;
  level: "ERROR" | "INFO" | "WARN";
  message: string;
}

export class LoggerRecorder implements LoggerLike {
  public drained = false;
  public readonly entries: RecordedLogEntry[] = [];

  public error(message: string, context?: LogContext): void {
    this.entries.push({
      context,
      level: "ERROR",
      message,
    });
  }

  public info(message: string, context?: LogContext): void {
    this.entries.push({
      context,
      level: "INFO",
      message,
    });
  }

  public warn(message: string, context?: LogContext): void {
    this.entries.push({
      context,
      level: "WARN",
      message,
    });
  }

  public drain(): Promise<void> {
    this.drained = true;
    return Promise.resolve();
  }
}
