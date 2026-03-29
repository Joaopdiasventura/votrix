/* eslint-disable @typescript-eslint/no-explicit-any */
import type { IncomingMessage, ServerResponse } from "node:http";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface FrameworkRequest extends IncomingMessage {
  body?: unknown;
  params: Record<string, string>;
  query: Record<string, string>;
}

export type FrameworkResponse = ServerResponse;

export type HandlerResponse = any;

export type NextFunction = (error?: Error) => void | Promise<void>;

export type Handler = (
  req: FrameworkRequest,
  res: FrameworkResponse,
  next: NextFunction,
) => HandlerResponse;

export type ErrorMiddleware = (
  req: FrameworkRequest,
  res: FrameworkResponse,
  next: NextFunction,
  error: Error,
) => HandlerResponse;

export type Middleware = Handler | ErrorMiddleware;
