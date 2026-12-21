import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ApiError } from "../api-error.js";
import type { Env } from "../env.js";
import { readSessionCookie } from "./cookies.js";
import { setAuth } from "./request-context.js";
import { hashSessionToken, resolveSession, type SessionStore } from "./session.js";

// Express 5 forwards a rejected promise from an async handler to the error handler.
// The middleware never clears the cookie on a 401 (D22 option b): only logout does.
export function requireAuth(env: Env, store: SessionStore, now: () => Date): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = readSessionCookie(req, env);
    if (token === undefined) {
      throw new ApiError(401, "UNAUTHENTICATED");
    }
    const resolved = await resolveSession(store, hashSessionToken(token), now());
    if (resolved === null) {
      throw new ApiError(401, "UNAUTHENTICATED");
    }
    setAuth(res, resolved);
    next();
  };
}
