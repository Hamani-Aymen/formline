import type { RequestHandler, Response } from "express";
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

function rateLimited(windowMs: number): ApiError {
  return new ApiError(429, "RATE_LIMITED", { headers: { "Retry-After": String(Math.ceil(windowMs / 1000)) } });
}

export interface AuthRateLimiters {
  loginIp: RequestHandler;
  loginPair: RequestHandler;
  register: RequestHandler;
}

export function createAuthRateLimiters(
  options: RateLimitOptions,
  pairKey: (res: Response) => string,
): AuthRateLimiters {
  const loginIp = rateLimit({
    windowMs: LOGIN_WINDOW_MS,
    limit: options.loginIpLimit ?? 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => !IP_COUNTED_STATUSES.has(res.statusCode),
    handler: (_req, _res, next) => {
      next(rateLimited(LOGIN_WINDOW_MS));
    },
  });

  const loginPair = rateLimit({
    windowMs: LOGIN_WINDOW_MS,
    limit: options.loginPairLimit ?? 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    keyGenerator: (req, res) => `${ipKeyGenerator(req.ip ?? "")}|${pairKey(res)}`,
    handler: (_req, _res, next) => {
      next(rateLimited(LOGIN_WINDOW_MS));
    },
  });

  const register = rateLimit({
    windowMs: REGISTER_WINDOW_MS,
    limit: options.registerLimit ?? 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(rateLimited(REGISTER_WINDOW_MS));
    },
  });

  return { loginIp, loginPair, register };
}
