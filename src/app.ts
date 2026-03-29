import { createServer, type Server } from "node:http";
import {
  createParseBodyMiddleware,
  createRequestLoggerMiddleware,
} from "./middlewares/index.ts";
import type { LoggerLike } from "./logger.ts";
import { kMountRouter, Router, type RouterOptions } from "./router.ts";
import type {
  FrameworkRequest,
  FrameworkResponse,
  Handler,
  Middleware,
  NextFunction,
} from "./types.ts";

export interface AppOptions {
  enableBodyParser?: boolean;
  enableRequestLogging?: boolean;
  logger?: LoggerLike;
  middlewares?: Middleware[];
  router?: Router;
  routerOptions?: RouterOptions;
}

export class App {
  private readonly logger?: LoggerLike;
  private readonly router: Router;
  private server?: Server;

  public constructor(options: AppOptions = {}) {
    this.logger = options.logger;
    this.router =
      options.router ??
      new Router({ ...options.routerOptions, logger: this.logger });

    const enableRequestLogging =
      options.enableRequestLogging ?? this.logger != undefined;
    const enableBodyParser = options.enableBodyParser ?? true;

    if (enableRequestLogging && this.logger)
      this.use(createRequestLoggerMiddleware({ logger: this.logger }));

    if (enableBodyParser)
      this.use(createParseBodyMiddleware({ logger: this.logger }));

    for (const middleware of options.middlewares ?? []) this.use(middleware);
  }

  public use(middleware: Middleware): this {
    this.router.use(middleware);
    return this;
  }

  public mount(router: Router): this {
    this.use(
      (req: FrameworkRequest, res: FrameworkResponse, next: NextFunction) => {
        const result = router[kMountRouter](req, res);

        if (App.isPromiseLike(result)) {
          return result.then((handled) => {
            if (!handled && !res.writableEnded) return next();
          });
        }

        if (!result && !res.writableEnded) return next();
      },
    );

    return this;
  }

  public get(path: string, handler: Handler): this {
    this.router.get(path, handler);
    return this;
  }

  public post(path: string, handler: Handler): this {
    this.router.post(path, handler);
    return this;
  }

  public patch(path: string, handler: Handler): this {
    this.router.patch(path, handler);
    return this;
  }

  public put(path: string, handler: Handler): this {
    this.router.put(path, handler);
    return this;
  }

  public delete(path: string, handler: Handler): this {
    this.router.delete(path, handler);
    return this;
  }

  public getServer(): Server | undefined {
    return this.server;
  }

  public async listen(port: number, hostName = "127.0.0.1"): Promise<Server> {
    if (this.server?.listening) return this.server;

    this.server = createServer((req, res) => {
      void this.router.handleRequest(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        this.server?.off("listening", onListening);
        reject(error);
      };

      const onListening = (): void => {
        this.server?.off("error", onError);
        resolve();
      };

      this.server?.once("error", onError);
      this.server?.once("listening", onListening);
      this.server?.listen(port, hostName);
    });

    const address = this.server.address();
    const resolvedPort =
      typeof address == "object" && address ? address.port : port;

    this.logger?.info("server_started", {
      hostName,
      port: resolvedPort,
      url: `http://${hostName}:${resolvedPort}/`,
    });

    return this.server;
  }

  public async close(): Promise<void> {
    if (!this.server) {
      await this.logger?.drain?.();
      return;
    }

    await new Promise<void>((resolve, reject) => {
      this.server?.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    this.server = undefined;
    await this.logger?.drain?.();
  }

  private static isPromiseLike(value: unknown): value is Promise<boolean> {
    return (
      typeof value == "object" &&
      value != null &&
      "then" in value &&
      typeof value.then == "function"
    );
  }
}
