import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { ApiError } from "../api-error.js";
import { clientKey } from "../auth/rate-limits.js";

// Per-IP limits for the unauthenticated routes (plan P1). In memory, like the auth limiters.
// The per-IP key is only as good as the proxy setting in front of the app (plan risk L12).

const WINDOW_MS = 60 * 1000;

export interface PublicRateLimitOptions {
  getLimit?: number;
  postLimit?: number;
}

export interface PublicRateLimiters {
  get: RequestHandler;
  post: RequestHandler;
}

function limiter(limit: number): RequestHandler {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (req) => clientKey(req),
    handler: (_req, _res, next) => {
      next(new ApiError(429, "RATE_LIMITED"));
    },
  });
}

export function createPublicRateLimiters(options: PublicRateLimitOptions): PublicRateLimiters {
  return { get: limiter(options.getLimit ?? 60), post: limiter(options.postLimit ?? 10) };
}
