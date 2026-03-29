declare module "autocannon" {
  export interface Result {
    latency: {
      average: number;
      p90: number;
      p95: number;
      p97_5: number;
      p99: number;
    };
    requests: {
      average: number;
    };
    throughput: {
      average: number;
    };
  }

  export interface Options {
    body?: string;
    connections: number;
    duration: number;
    headers?: Record<string, string>;
    method: string;
    pipelining: number;
    url: string;
  }

  export interface Instance {
    on(event: "error", listener: (error: Error) => void): Instance;
  }

  export default function autocannon(
    options: Options,
    callback: (error: Error | null, result: Result) => void,
  ): Instance;
}

declare module "express" {
  import type { IncomingMessage, ServerResponse } from "node:http";

  export interface Request extends IncomingMessage {
    body: unknown;
    params: Record<string, string>;
    query: Record<string, string | undefined>;
  }

  export interface Response extends ServerResponse {
    json(body: unknown): void;
    status(code: number): Response;
  }

  export interface Application {
    (req: IncomingMessage, res: ServerResponse): void;
    disable(setting: string): void;
    use(...handlers: unknown[]): void;
    get(path: string, handler: (req: Request, res: Response) => void): void;
    post(path: string, handler: (req: Request, res: Response) => void): void;
  }

  interface ExpressModule {
    (): Application;
    json(): unknown;
  }

  const express: ExpressModule;
  export default express;
}
