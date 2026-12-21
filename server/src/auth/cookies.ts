import type { CookieOptions, Request, Response } from "express";
import type { Env } from "../env.js";
import { SESSION_ABSOLUTE_MS } from "./session.js";

export function sessionCookieName(env: Env): string {
  return env.NODE_ENV === "production" ? "__Host-formline_session" : "formline_session";
}

function baseOptions(env: Env): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  };
}

// D9: Max-Age 7 days, set at login and register, never refreshed.
export function setSessionCookie(res: Response, env: Env, token: string): void {
  res.cookie(sessionCookieName(env), token, { ...baseOptions(env), maxAge: SESSION_ABSOLUTE_MS });
}

// Only logout clears the cookie (D22 option b): requireAuth never does.
export function clearSessionCookie(res: Response, env: Env): void {
  res.clearCookie(sessionCookieName(env), baseOptions(env));
}

export function readSessionCookie(req: Request, env: Env): string | undefined {
  const cookies: unknown = req.cookies;
  if (typeof cookies !== "object" || cookies === null) {
    return undefined;
  }
  const value = (cookies as Record<string, unknown>)[sessionCookieName(env)];
  return typeof value === "string" && value !== "" ? value : undefined;
}
