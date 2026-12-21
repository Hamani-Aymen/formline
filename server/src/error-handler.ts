import type { NextFunction, Request, Response } from "express";
import { ApiError, internalError, sendError } from "./api-error.js";
import { getRequestId } from "./request-id.js";

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

// Strict classification (plan 4.3): only ApiError instances become client errors.
// Anything else, including objects that merely carry a `status`, is a 500. The auth-route
// body parser adapter converts its own errors into ApiError before they reach this handler.
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof ApiError) {
    sendError(res, err);
    return;
  }

  // Redacted diagnostic: method, path (no query string), error class and request id only.
  // Never log the error message, request headers, cookies, or body.
  console.error(`Unhandled error on ${req.method} ${req.path}: ${errorName(err)} (request ${getRequestId(res)})`);
  sendError(res, internalError());
}
