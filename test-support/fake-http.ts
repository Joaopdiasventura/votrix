import { EventEmitter } from "node:events";
import type { FrameworkRequest, FrameworkResponse } from "../src/types.ts";

export class StubRequest extends EventEmitter {
  public body?: unknown;
  public headers: Record<string, string> = { host: "127.0.0.1" };
  public method?: string;
  public params: Record<string, string> = {};
  public query: Record<string, string> = {};
  public url?: string;

  public constructor(init: { method?: string; url?: string } = {}) {
    super();
    this.method = init.method;
    this.url = init.url;
  }

  public asFrameworkRequest(): FrameworkRequest {
    return this as unknown as FrameworkRequest;
  }
}

export class StubResponse extends EventEmitter {
  public readonly bodyChunks: Array<Buffer | Uint8Array | string> = [];
  public readonly headers = new Map<string, string>();
  public statusCode = 200;
  public writableEnded = false;

  public end(chunk?: Buffer | Uint8Array | string): this {
    if (chunk != undefined) this.bodyChunks.push(chunk);
    this.writableEnded = true;
    return this;
  }

  public hasHeader(name: string): boolean {
    return this.headers.has(name.toLowerCase());
  }

  public setHeader(name: string, value: string): this {
    this.headers.set(name.toLowerCase(), value);
    return this;
  }

  public asFrameworkResponse(): FrameworkResponse {
    return this as unknown as FrameworkResponse;
  }

  public bodyAsString(): string {
    return this.bodyChunks
      .map((chunk) => (typeof chunk == "string" ? chunk : Buffer.from(chunk).toString()))
      .join("");
  }
}
