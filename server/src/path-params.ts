import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { ApiError } from "./api-error.js";

const idSchema = z.guid();
const SLUG_PATTERN = /^[a-z0-9-]{1,64}$/u;

/**
 * A malformed id is a missing resource (plan P11): the same `404` as an id that matches nothing.
 * Validating before any SQL also keeps Postgres from rejecting the uuid cast with a `500`.
 */
export function parseIdParam(value: unknown): string {
  const result = idSchema.safeParse(value);
  if (!result.success) {
    throw new ApiError(404, "NOT_FOUND");
  }
  return result.data;
}

/** Public slugs are `[a-z0-9-]`, at most 64 characters (SPEC section 4). Anything else is a `404`. */
export function parseSlugParam(value: unknown): string {
  if (typeof value !== "string" || !SLUG_PATTERN.test(value)) {
    throw new ApiError(404, "NOT_FOUND");
  }
  return value;
}

/**
 * Error middleware for a router that has parameter routes. Express raises a `URIError` while
 * percent-decoding a malformed path parameter, so this is the point of decoding: it is mounted
 * last inside the router, and only a real `URIError` instance (never a `status` property that any
 * code could set) becomes the `404` of P11. Everything else continues to the error handler.
 */
export function malformedPathToNotFound(err: unknown, _req: Request, _res: Response, next: NextFunction): void {
  next(err instanceof URIError ? new ApiError(404, "NOT_FOUND") : err);
}
