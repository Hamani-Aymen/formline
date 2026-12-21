import type { Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { ApiError } from "../api-error.js";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const REGISTER_WINDOW_MS = 60 * 60 * 1000;

export interface RateLimitOptions {
  loginIpLimit?: number;
  loginPairLimit?: number;
  registerLimit?: number;
}

// Plan 9.2 / D20. The per-IP login limiter counts exactly these statuses; every other status
// (2xx, 3xx, 5xx, anything else) is refunded. A 429 produced by the inner pair limiter passes
// back out through this limiter and is counted here too.
const IP_COUNTED_STATUSES: ReadonlySet<number> = new Set([400, 401, 413, 415, 429]);

// The limiter library already sets an accurate `Retry-After` (the seconds left in the current
// window) before calling the handler, so the error carries no header of its own.
function rateLimited(): ApiError {
  return new ApiError(429, "RATE_LIMITED");
}

/** A request without a client address cannot be attributed to a bucket, so it is an error (500). */
export class MissingClientAddressError extends Error {
  constructor() {
    super("request has no client address");
    this.name = "MissingClientAddressError";
  }
}

export function clientKey(req: Pick<Request, "ip">): string {
  if (req.ip === undefined) {
    throw new MissingClientAddressError();
  }
  return ipKeyGenerator(req.ip);
}

export interface AuthRateLimiters {
  loginIp: RequestHandler;
  loginPair: RequestHandler;
  register: RequestHandler;
}

export function createAuthRateLimiters(
  options: RateLimitOptions,
  pairEmail: (req: Request) => string,
): AuthRateLimiters {
  const loginIp = rateLimit({
    windowMs: LOGIN_WINDOW_MS,
    limit: options.loginIpLimit ?? 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => !IP_COUNTED_STATUSES.has(res.statusCode),
    keyGenerator: (req) => clientKey(req),
    handler: (_req, _res, next) => {
      next(rateLimited());
    },
  });

  const loginPair = rateLimit({
    windowMs: LOGIN_WINDOW_MS,
    limit: options.loginPairLimit ?? 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    keyGenerator: (req) => `${clientKey(req)}|${pairEmail(req)}`,
    handler: (_req, _res, next) => {
      next(rateLimited());
    },
  });

  const register = rateLimit({
    windowMs: REGISTER_WINDOW_MS,
    limit: options.registerLimit ?? 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (req) => clientKey(req),
    handler: (_req, _res, next) => {
      next(rateLimited());
    },
  });

  return { loginIp, loginPair, register };
}
