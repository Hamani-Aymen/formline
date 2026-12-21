import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const REQUEST_ID_HEADER = "X-Request-Id";

// D1: every response carries a server-generated id in a header, and the server log line includes it.
// A client-supplied id is ignored. The id is never part of a response body.
export function requestId(_req: Request, res: Response, next: NextFunction): void {
  const id = randomUUID();
  res.locals["requestId"] = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
}

export function getRequestId(res: Response): string {
  const value: unknown = res.locals["requestId"];
  return typeof value === "string" ? value : "-";
}
