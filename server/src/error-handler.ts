import type { NextFunction, Request, Response } from "express";

// Placeholder error bodies. The API error envelope is decided in Module 3.
const CLIENT_ERROR_CODES: Readonly<Record<number, string>> = {
  400: "BAD_REQUEST",
  413: "PAYLOAD_TOO_LARGE",
};

function clientErrorStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) {
    return undefined;
  }
  const status = "status" in err ? err.status : "statusCode" in err ? err.statusCode : undefined;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status < 500) {
    return status;
  }
  return undefined;
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const status = clientErrorStatus(err);
  if (status !== undefined) {
    res.status(status).json({ error: CLIENT_ERROR_CODES[status] ?? "REQUEST_ERROR" });
    return;
  }

  // Redacted diagnostic: method, path (no query string) and error class only.
  // Never log the error message, request headers, cookies, or body.
  console.error(`Unhandled error on ${req.method} ${req.path}: ${errorName(err)}`);
  res.status(500).json({ error: "INTERNAL_ERROR" });
}
