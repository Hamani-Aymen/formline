import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { ApiError } from "./api-error.js";

export const AUTH_BODY_LIMIT = "100kb";

function readProperty(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

// Maps errors that body-parser and raw-body produce (plan 4.3 table). Trust comes from
// where the error was produced (inside this adapter), not from a status property in general.
// Anything not in the table is returned unchanged and ends up as a 500.
export function mapParserError(err: unknown): unknown {
  const type = readProperty(err, "type");
  switch (type) {
    case "entity.too.large":
      return new ApiError(413, "PAYLOAD_TOO_LARGE");
    case "entity.parse.failed":
    case "request.aborted":
    case "request.size.invalid":
      return new ApiError(400, "BAD_REQUEST");
    case "charset.unsupported":
    case "encoding.unsupported":
      return new ApiError(415, "UNSUPPORTED_MEDIA_TYPE");
    case undefined:
      // A corrupt compressed body: wrapped by body-parser as a 400 without a `type`.
      return readProperty(err, "status") === 400 ? new ApiError(400, "BAD_REQUEST") : err;
    default:
      return err;
  }
}

/** JSON body parser with a byte limit; parser errors become the same `ApiError`s as on auth routes. */
export function jsonParser(limit: string | number): RequestHandler {
  const parser = express.json({ limit });
  return (req: Request, res: Response, next: NextFunction): void => {
    parser(req, res, (err?: unknown) => {
      if (err === undefined || err === null) {
        next();
        return;
      }
      next(mapParserError(err));
    });
  };
}

export function authJsonParser(): RequestHandler {
  return jsonParser(AUTH_BODY_LIMIT);
}
