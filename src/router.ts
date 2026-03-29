import type { IncomingMessage, ServerResponse } from "node:http";
import { ensureError } from "./internal/errors.ts";
import { sendResponse } from "./internal/response.ts";
import type { LoggerLike } from "./logger.ts";
import type {
  ErrorMiddleware,
  FrameworkRequest,
  HandlerResponse,
  Handler,
  HttpMethod,
  Middleware,
  NextFunction,
} from "./types.ts";

interface RouteMatch {
  hasParams: boolean;
  params: Record<string, string>;
  route: RegisteredRoute;
}

interface RegisteredRoute {
  acceptsNext: boolean;
  handler: Handler;
}

interface TreeRoute extends RegisteredRoute {
  paramNames: string[];
}

interface RouteNode {
  children: Map<string, RouteNode>;
  dynamicChild?: RouteNode;
  routes: Partial<Record<HttpMethod, TreeRoute>>;
}

interface RequestHandlingOptions {
  bubbleUnhandledError: boolean;
  fallthroughOnNoMatch: boolean;
}

type StaticRouteStore = Record<HttpMethod, Map<string, RegisteredRoute>>;

export const kMountRouter = Symbol("router.mount");

function decodeQueryComponent(value: string): string {
  if (value.length == 0) return "";

  try {
    return decodeURIComponent(value.replaceAll("+", " "));
  } catch {
    return value;
  }
}

export interface RouterOptions {
  logger?: LoggerLike;
}

export class Router {
  private readonly logger?: LoggerLike;
  private readonly errorMiddlewares: ErrorMiddleware[] = [];
  private readonly middlewares: Handler[] = [];
  private readonly root: RouteNode = Router.createNode();
  private readonly staticRoutes: StaticRouteStore =
    Router.createStaticRouteStore();

  public constructor(options: RouterOptions = {}) {
    this.logger = options.logger;
  }

  public use(middleware: Middleware): this {
    if (middleware.length == 4) {
      this.errorMiddlewares.push(middleware as ErrorMiddleware);
      return this;
    }

    this.middlewares.push(middleware as Handler);
    return this;
  }

  public get(path: string, handler: Handler): this {
    this.register("GET", path, handler);
    return this;
  }

  public post(path: string, handler: Handler): this {
    this.register("POST", path, handler);
    return this;
  }

  public patch(path: string, handler: Handler): this {
    this.register("PATCH", path, handler);
    return this;
  }

  public put(path: string, handler: Handler): this {
    this.register("PUT", path, handler);
    return this;
  }

  public delete(path: string, handler: Handler): this {
    this.register("DELETE", path, handler);
    return this;
  }

  public async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    await this.handle(req, res, {
      bubbleUnhandledError: false,
      fallthroughOnNoMatch: false,
    });
  }

  public [kMountRouter](
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> | boolean {
    return this.handle(req, res, {
      bubbleUnhandledError: true,
      fallthroughOnNoMatch: true,
    });
  }

  private handle(
    req: IncomingMessage,
    res: ServerResponse,
    options: RequestHandlingOptions,
  ): Promise<boolean> | boolean {
    const request = this.decorateRequest(req);
    const rawUrl = req.url ?? "/";
    const queryIndex = rawUrl.indexOf("?");

    if (this.middlewares.length == 0) {
      return this.dispatchRoute(request, res, rawUrl, queryIndex, options);
    }

    return this.runMiddlewares(request, res, rawUrl, queryIndex, options);
  }

  private decorateRequest(req: IncomingMessage): FrameworkRequest {
    const request = req as FrameworkRequest;
    request.params = {};
    request.query = {};

    return request;
  }

  private async runMiddlewares(
    req: FrameworkRequest,
    res: ServerResponse,
    rawUrl: string,
    queryIndex: number,
    options: RequestHandlingOptions,
  ): Promise<boolean> {
    let index = 0;
    let handled = false;

    const next: NextFunction = async (error?: Error): Promise<void> => {
      if (error) {
        handled = await this.runErrorMiddlewares(req, res, error, options);
        return;
      }

      while (index < this.middlewares.length) {
        try {
          let delegated = false;
          await this.middlewares[index++](req, res, async (nextError) => {
            delegated = true;
            await next(nextError);
          });
          if (!delegated) handled = true;
          return;
        } catch (caughtError) {
          error = ensureError(caughtError, "Unknown middleware error");
          break;
        }
      }

      if (error) {
        handled = await this.runErrorMiddlewares(req, res, error, options);
        return;
      }

      handled = await this.dispatchRoute(req, res, rawUrl, queryIndex, options);
    };

    await next();
    return handled;
  }

  private async runErrorMiddlewares(
    req: FrameworkRequest,
    res: ServerResponse,
    initialError: Error,
    options: RequestHandlingOptions,
  ): Promise<boolean> {
    let error = initialError;
    let index = 0;
    let handled = false;

    const next: NextFunction = async (nextError?: Error): Promise<void> => {
      if (nextError) error = nextError;

      while (index < this.errorMiddlewares.length) {
        try {
          let delegated = false;
          await this.errorMiddlewares[index++](
            req,
            res,
            async (forwardedError?: Error) => {
              delegated = true;
              await next(forwardedError);
            },
            error,
          );
          if (!delegated) handled = true;
          return;
        } catch (caughtError) {
          error = ensureError(caughtError, "Unknown middleware error");
        }
      }

      if (options.bubbleUnhandledError) throw error;

      this.fallbackHandler(res, error);
      handled = true;
    };

    await next(error);
    return handled;
  }

  private async dispatchRoute(
    req: FrameworkRequest,
    res: ServerResponse,
    rawUrl: string,
    queryIndex: number,
    options: RequestHandlingOptions,
  ): Promise<boolean> {
    const pathname =
      queryIndex == -1
        ? Router.normalizePath(rawUrl)
        : Router.normalizePath(
            queryIndex == 0 ? "/" : rawUrl.slice(0, queryIndex),
          );
    const route = this.matchRoute(req.method as HttpMethod, pathname);

    if (!route) {
      if (options.fallthroughOnNoMatch) return false;

      this.fallbackHandler(res);
      return true;
    }

    if (queryIndex != -1)
      req.query = this.parseQueryString(rawUrl.slice(queryIndex + 1));

    if (route.hasParams) req.params = route.params;

    try {
      const { acceptsNext, handler } = route.route;

      if (!acceptsNext) {
        const result = handler(req, res, Router.unusedNext.bind(Router));
        const resolvedResult = this.isPromiseLike(result)
          ? await result
          : result;
        sendResponse(res, resolvedResult);
        return true;
      }

      let delegated = false;
      const result = handler(req, res, async (error?: Error) => {
        delegated = true;
        if (!error) return Promise.resolve();
        await this.runErrorMiddlewares(req, res, error, options);
      });
      const resolvedResult = this.isPromiseLike(result) ? await result : result;

      if (delegated) return true;

      sendResponse(res, resolvedResult);
      return true;
    } catch (error) {
      await this.runErrorMiddlewares(
        req,
        res,
        ensureError(error, "Unknown handler error"),
        options,
      );
      return true;
    }
  }

  private fallbackHandler(res: ServerResponse, error?: Error): void {
    if (!error) {
      res.statusCode = 404;
      res.end("Not Found");
      return;
    }

    this.logger?.error("unhandled_request_error", {
      errorMessage: error.message,
      stack: error.stack,
    });

    res.statusCode = 500;
    res.end(`Internal Server Error: ${error.message}`);
  }

  private register(method: HttpMethod, path: string, handler: Handler): void {
    const normalizedPath = Router.normalizePath(path);
    const segments = this.getSegments(path);
    const acceptsNext = handler.length >= 3;

    if (segments.every((segment) => !segment.startsWith(":"))) {
      this.staticRoutes[method].set(normalizedPath, {
        acceptsNext,
        handler,
      });
      return;
    }

    const paramNames: string[] = [];
    let currentNode = this.root;

    for (const segment of segments) {
      if (segment.startsWith(":")) {
        paramNames.push(segment.slice(1));
        currentNode.dynamicChild ??= Router.createNode();
        currentNode = currentNode.dynamicChild;
        continue;
      }

      const child = currentNode.children.get(segment);
      if (child) {
        currentNode = child;
        continue;
      }

      const nextNode = Router.createNode();
      currentNode.children.set(segment, nextNode);
      currentNode = nextNode;
    }

    currentNode.routes[method] = {
      acceptsNext,
      handler,
      paramNames,
    };
  }

  private matchRoute(
    requestMethod: HttpMethod,
    pathname: string,
  ): RouteMatch | undefined {
    const staticRouteStore = this.staticRoutes[requestMethod];
    if (!staticRouteStore) return undefined;

    const staticRoute = staticRouteStore.get(pathname);
    if (staticRoute) {
      return {
        hasParams: false,
        params: {},
        route: staticRoute,
      };
    }

    let currentNode = this.root;
    let segmentStart = -1;
    const values: string[] = [];

    for (let index = 0; index <= pathname.length; index++) {
      const isBoundary =
        index == pathname.length || pathname.charCodeAt(index) == 47;

      if (!isBoundary) {
        if (segmentStart == -1) segmentStart = index;
        continue;
      }

      if (segmentStart == -1 || index == segmentStart) {
        segmentStart = -1;
        continue;
      }

      const segment = pathname.slice(segmentStart, index);
      const staticChild = currentNode.children.get(segment);
      if (staticChild) {
        currentNode = staticChild;
        segmentStart = -1;
        continue;
      }

      if (!currentNode.dynamicChild) return undefined;

      values.push(segment);
      currentNode = currentNode.dynamicChild;
      segmentStart = -1;
    }

    const route = currentNode.routes[requestMethod];
    if (!route) return undefined;

    return {
      hasParams: route.paramNames.length > 0,
      params: this.buildParams(route.paramNames, values),
      route,
    };
  }

  private buildParams(
    paramNames: string[],
    values: string[],
  ): Record<string, string> {
    if (paramNames.length == 0) return {};

    const params: Record<string, string> = {};

    for (let index = 0; index < paramNames.length; index++)
      params[paramNames[index]] = values[index] ?? "";

    return params;
  }

  private getSegments(path: string): string[] {
    const segments: string[] = [];
    let segmentStart = -1;

    for (let index = 0; index <= path.length; index++) {
      const isBoundary = index == path.length || path.charCodeAt(index) == 47;

      if (!isBoundary) {
        if (segmentStart == -1) segmentStart = index;
        continue;
      }

      if (segmentStart == -1 || index == segmentStart) {
        segmentStart = -1;
        continue;
      }

      segments.push(path.slice(segmentStart, index));
      segmentStart = -1;
    }

    return segments;
  }

  private parseQueryString(queryString: string): Record<string, string> {
    if (queryString.length == 0) return {};

    const query: Record<string, string> = {};
    let index = 0;

    while (index <= queryString.length) {
      const separatorIndex = queryString.indexOf("&", index);
      const pairEnd =
        separatorIndex == -1 ? queryString.length : separatorIndex;
      const pair = queryString.slice(index, pairEnd);

      if (pair.length > 0) {
        const equalsIndex = pair.indexOf("=");
        const rawKey = equalsIndex == -1 ? pair : pair.slice(0, equalsIndex);
        const rawValue = equalsIndex == -1 ? "" : pair.slice(equalsIndex + 1);

        query[decodeQueryComponent(rawKey)] = decodeQueryComponent(rawValue);
      }

      if (separatorIndex == -1) break;
      index = separatorIndex + 1;
    }

    return query;
  }

  private isPromiseLike(value: unknown): value is Promise<HandlerResponse> {
    return (
      typeof value == "object" &&
      value != null &&
      "then" in value &&
      typeof value.then == "function"
    );
  }

  private static createNode(): RouteNode {
    return {
      children: new Map(),
      routes: {},
    };
  }

  private static createStaticRouteStore(): StaticRouteStore {
    return {
      DELETE: new Map(),
      GET: new Map(),
      PATCH: new Map(),
      POST: new Map(),
      PUT: new Map(),
    };
  }

  private static normalizePath(path: string): string {
    return path.length == 0 ? "/" : path;
  }

  private static unusedNext(): void {}
}
