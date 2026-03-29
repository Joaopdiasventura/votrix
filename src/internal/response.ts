import type { ServerResponse } from "node:http";
import type { HandlerResponse } from "../types.ts";

const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const TEXT_CONTENT_TYPE = "text/plain; charset=utf-8";

export function sendResponse(res: ServerResponse, body: HandlerResponse): void {
  if (res.writableEnded) return;

  if (body == undefined) {
    res.statusCode = res.statusCode == 200 ? 204 : res.statusCode;
    res.end();
    return;
  }

  if (body instanceof Uint8Array) {
    res.end(body);
    return;
  }

  if (typeof body == "string") {
    if (!res.hasHeader("Content-Type"))
      res.setHeader("Content-Type", TEXT_CONTENT_TYPE);

    res.end(body);
    return;
  }

  if (!res.hasHeader("Content-Type"))
    res.setHeader("Content-Type", JSON_CONTENT_TYPE);

  res.end(JSON.stringify(body));
}
