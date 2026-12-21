import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ApiError } from "../api-error.js";
import type { Env } from "../env.js";
import { readSessionCookie } from "./cookies.js";
import { hashSessionToken, resolveSession, type SessionStore, type SessionUser } from "./session.js";

export interface AuthContext {
  sessionId: string;
  user: SessionUser;
}

export function getAuth(res: Response): AuthContext {
  const value: unknown = res.locals["auth"];
  if (typeof value !== "object" || value === null) {
    throw new Error("requireAuth did not run");
  }
  return value as AuthContext;
}

// Express 5 forwards a rejected promise from an async handler to the error handler.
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
    res.locals["auth"] = resolved;
    next();
  };
}
