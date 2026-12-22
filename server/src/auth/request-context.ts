import type { Request, Response } from "express";
import type { LoginInput } from "./schemas.js";
import type { SessionUser } from "./session.js";

// Typed per-request data handed from one middleware to the next. WeakMaps key on the request or
// response object, so nothing is read back through an untyped `res.locals` cast and nothing
// outlives the request.

export interface AuthContext {
  sessionId: string;
  user: SessionUser;
}

const authByResponse = new WeakMap<Response, AuthContext>();
const loginInputByRequest = new WeakMap<Request, LoginInput>();

export function setAuth(res: Response, context: AuthContext): void {
  authByResponse.set(res, context);
}

export function getAuth(res: Response): AuthContext {
  const context = authByResponse.get(res);
  if (context === undefined) {
    throw new Error("requireAuth did not run");
  }
  return context;
}

export function setLoginInput(req: Request, input: LoginInput): void {
  loginInputByRequest.set(req, input);
}

export function getLoginInput(req: Request): LoginInput {
  const input = loginInputByRequest.get(req);
  if (input === undefined) {
    throw new Error("login input was not validated");
  }
  return input;
}
