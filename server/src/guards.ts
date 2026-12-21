import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ApiError } from "./api-error.js";

const STATE_CHANGING_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH", "DELETE"]);
export const CLIENT_HEADER = "x-formline-request";

// Plan 9.1: exact string equality against the normalized allowed origin. Missing, `null` or
// foreign `Origin` on a state-changing request is a 403. GET, HEAD and OPTIONS are not guarded.
export function originGuard(clientOrigin: string): RequestHandler {
  const allowed = new URL(clientOrigin).origin;
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING_METHODS.has(req.method)) {
      next();
      return;
    }
    if (req.get("origin") !== allowed) {
      next(new ApiError(403, "ORIGIN_NOT_ALLOWED"));
      return;
    }
    next();
  };
}

export function clientHeaderGuard(req: Request, _res: Response, next: NextFunction): void {
  if (STATE_CHANGING_METHODS.has(req.method) && req.get(CLIENT_HEADER) !== "1") {
    next(new ApiError(403, "CLIENT_HEADER_REQUIRED"));
    return;
  }
  next();
}

export function noStore(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Cache-Control", "no-store");
  next();
}
