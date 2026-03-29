import { ensureError } from "../internal/errors.ts";
import type { LoggerLike } from "../logger.ts";
import type { Handler } from "../types.ts";

export interface ParseBodyMiddlewareOptions {
  logger?: LoggerLike;
}

function shouldSkipBodyParsing(method?: string): boolean {
  return method == "GET" || method == "DELETE";
}

function hasRequestBody(
  contentLengthHeader?: string,
  transferEncodingHeader?: string,
): boolean {
  if (transferEncodingHeader) return true;
  if (!contentLengthHeader) return false;

  return Number(contentLengthHeader) > 0;
}

export function createParseBodyMiddleware(
  options: ParseBodyMiddlewareOptions = {},
): Handler {
  return (req, res, next) => {
    if (shouldSkipBodyParsing(req.method)) return next();
    if (
      !hasRequestBody(
        req.headers["content-length"],
        req.headers["transfer-encoding"],
      )
    ) {
      req.body = undefined;
      return next();
    }

    let singleChunk: Buffer | string | undefined;
    let bufferedChunks: Buffer[] | undefined;
    let totalLength = 0;

    req.once("error", (error) => {
      void next(ensureError(error, "Request stream error"));
    });

    req.on("data", (chunk: Buffer | string) => {
      if (singleChunk == undefined && bufferedChunks == undefined) {
        singleChunk = chunk;
        totalLength =
          typeof chunk == "string" ? Buffer.byteLength(chunk) : chunk.length;
        return;
      }

      if (bufferedChunks == undefined) {
        bufferedChunks = [];

        if (singleChunk != undefined) {
          bufferedChunks.push(
            typeof singleChunk == "string"
              ? Buffer.from(singleChunk)
              : singleChunk,
          );
        }
      }

      bufferedChunks.push(
        typeof chunk == "string" ? Buffer.from(chunk) : chunk,
      );
      totalLength +=
        typeof chunk == "string" ? Buffer.byteLength(chunk) : chunk.length;
      singleChunk = undefined;
    });

    req.once("end", () => {
      if (singleChunk == undefined && bufferedChunks == undefined) {
        req.body = undefined;
        void next();
        return;
      }

      try {
        const rawBody =
          bufferedChunks == undefined
            ? singleChunk!.toString()
            : Buffer.concat(bufferedChunks, totalLength).toString();

        if (rawBody.length == 0) {
          req.body = undefined;
          void next();
          return;
        }

        req.body = JSON.parse(rawBody);
        void next();
      } catch {
        options.logger?.warn("invalid_json_body", {
          method: req.method,
          path: req.url,
        });
        res.statusCode = 400;
        res.end("Invalid JSON");
      }
    });
  };
}
