import type { LoggerLike } from "../logger.ts";
import type { Handler } from "../types.ts";

export interface RequestLoggerMiddlewareOptions {
  logger: LoggerLike;
}

function getDurationInMs(startedAt: bigint): number {
  return Number(
    (Number(process.hrtime.bigint() - startedAt) / 1_000_000).toFixed(2),
  );
}

function logCompletedRequest(
  logger: LoggerLike,
  statusCode: number,
  context: Record<string, number | string | undefined>,
): void {
  if (statusCode >= 500) {
    logger.error("request_completed", context);
    return;
  }

  if (statusCode >= 400) {
    logger.warn("request_completed", context);
    return;
  }

  logger.info("request_completed", context);
}

export function createRequestLoggerMiddleware(
  options: RequestLoggerMiddlewareOptions,
): Handler {
  return (req, res, next) => {
    const startedAt = process.hrtime.bigint();
    let closedBeforeFinish = false;
    const method = req.method;
    const path = req.url;

    res.once("finish", (): void => {
      const statusCode = res.statusCode;
      logCompletedRequest(options.logger, statusCode, {
        method,
        path,
        statusCode,
        durationMs: getDurationInMs(startedAt),
      });
    });

    res.once("close", (): void => {
      if (closedBeforeFinish || res.writableEnded) return;
      closedBeforeFinish = true;

      options.logger.warn("request_aborted", {
        method,
        path,
        statusCode: res.statusCode,
        durationMs: getDurationInMs(startedAt),
      });
    });

    return next();
  };
}
